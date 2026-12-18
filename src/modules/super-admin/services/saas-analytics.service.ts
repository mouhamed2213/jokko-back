import { prisma } from "../../../config/prisma.js";
import { LATEST_SUBSCRIPTION_ORDER } from "../../../helpers/subscription-order.js";
import {
  ONLINE_WINDOW_MS,
  userActivityTracker,
} from "../../../helpers/user-activity.js";
import { SubscriptionLifecycleService } from "../../subscriptions/subscription-lifecycle.service.js";
import {
  aggregateProviderBreakdown,
  buildSixMonthTrend,
  computeActiveUserMetrics,
  computeDeltaPct,
  countDormantShops,
  extractExpiringTrials,
  getAnalyticsDateWindows,
  roundRate,
  type ExpiringTrialCandidate,
  type PaymentRecordForAnalytics,
  type SuperAdminSaasAnalytics,
} from "./saas-analytics.helpers.js";

export const SuperAdminSaasAnalyticsService = {
  getAnalytics: async (now: Date = new Date()): Promise<SuperAdminSaasAnalytics> => {
    await SubscriptionLifecycleService.processExpiredSubscriptions();

    const gracePeriodDays = await SubscriptionLifecycleService.getGracePeriodDays();
    const windows = getAnalyticsDateWindows(now);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      allShops,
      latestPrimarySubscriptions,
      successfulPayments,
      productsByShop,
      salesByShop,
      salesLast7DaysByShop,
      cashRegistersLast7DaysByShop,
      salesThisMonthAgg,
      salesPreviousMonthAgg,
      activeUsersCount,
      recentActiveUsers,
    ] = await Promise.all([
      prisma.shop.findMany({
        select: {
          id: true,
          primaryShopId: true,
          status: true,
          createdAt: true,
        },
      }),
      prisma.subscription.findMany({
        where: { shop: { is: { primaryShopId: null } } },
        distinct: ["shopId"],
        orderBy: [{ shopId: "asc" }, ...LATEST_SUBSCRIPTION_ORDER],
        select: {
          shopId: true,
          status: true,
          billingCycle: true,
          endDate: true,
          gracePeriodEndsAt: true,
          plan: { select: { code: true, name: true, price: true } },
          shop: {
            select: {
              id: true,
              name: true,
              ownerName: true,
              phone: true,
              countryCode: true,
            },
          },
        },
      }),
      prisma.payment.findMany({
        where: {
          status: "SUCCESS",
          paymentType: { in: ["SUBSCRIPTION", "RENEWAL"] },
        },
        select: {
          amount: true,
          provider: true,
          paidAt: true,
          createdAt: true,
          subscription: { select: { shopId: true } },
          shopOwner: { select: { shopId: true } },
        },
      }),
      prisma.product.groupBy({
        by: ["shopId"],
        _count: { _all: true },
      }),
      prisma.sale.groupBy({
        by: ["shopId"],
        where: { status: { not: "CANCELLED" } },
        _count: { _all: true },
      }),
      prisma.sale.groupBy({
        by: ["shopId"],
        where: {
          status: { not: "CANCELLED" },
          createdAt: { gte: windows.sevenDaysAgo },
        },
        _count: { _all: true },
      }),
      prisma.cashRegister.groupBy({
        by: ["shopId"],
        where: {
          openedAt: { gte: windows.sevenDaysAgo },
        },
        _count: { _all: true },
      }),
      prisma.sale.aggregate({
        where: {
          status: { not: "CANCELLED" },
          createdAt: { gte: windows.currentMonthStart },
        },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
      prisma.sale.aggregate({
        where: {
          status: { not: "CANCELLED" },
          createdAt: {
            gte: windows.previousMonthStart,
            lt: windows.currentMonthStart,
          },
        },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
      prisma.user.count({
        where: { isActive: true },
      }),
      prisma.user.findMany({
        where: {
          isActive: true,
          lastActiveAt: { gte: thirtyDaysAgo },
        },
        select: {
          id: true,
          lastActiveAt: true,
        },
      }),
    ]);

    // Map every shop (primary or secondary) to its primary shop ID
    const shopToPrimaryId = new Map<number, number>();
    const primaryShops: Array<{ id: number; status: string; createdAt: Date }> = [];
    for (const shop of allShops) {
      const rootId = shop.primaryShopId ?? shop.id;
      shopToPrimaryId.set(shop.id, rootId);
      if (shop.primaryShopId === null) {
        primaryShops.push({
          id: shop.id,
          status: shop.status,
          createdAt: shop.createdAt,
        });
      }
    }

    // Aggregate products & sales counts per primary shop
    const primaryProductCounts = new Map<number, number>();
    for (const row of productsByShop) {
      const primaryId = shopToPrimaryId.get(row.shopId) ?? row.shopId;
      primaryProductCounts.set(
        primaryId,
        (primaryProductCounts.get(primaryId) ?? 0) + row._count._all,
      );
    }

    const primarySalesCounts = new Map<number, number>();
    for (const row of salesByShop) {
      const primaryId = shopToPrimaryId.get(row.shopId) ?? row.shopId;
      primarySalesCounts.set(
        primaryId,
        (primarySalesCounts.get(primaryId) ?? 0) + row._count._all,
      );
    }

    // Active shops in the last 7 days (>= 1 sale or >= 1 cash register opened)
    const activeLast7DaysPrimaryIds = new Set<number>();
    for (const row of salesLast7DaysByShop) {
      activeLast7DaysPrimaryIds.add(shopToPrimaryId.get(row.shopId) ?? row.shopId);
    }
    for (const row of cashRegistersLast7DaysByShop) {
      activeLast7DaysPrimaryIds.add(shopToPrimaryId.get(row.shopId) ?? row.shopId);
    }

    // Process subscriptions: MRR, billing cycles, active trials, expiring trials, paid shops
    const convertedPrimaryShopIds = new Set<number>();
    let activeTrialsCount = 0;
    let mrr = 0;
    let monthlyPaidCount = 0;
    let annualPaidCount = 0;
    const trialCandidates: ExpiringTrialCandidate[] = [];

    for (const sub of latestPrimarySubscriptions) {
      const liveStatus = SubscriptionLifecycleService.getLifecycleInfo(
        sub,
        gracePeriodDays,
        now,
      ).status;

      if (liveStatus === "TRIAL") {
        activeTrialsCount += 1;
      }

      const isPaidPlan = sub.plan.code !== "FREE";
      if (liveStatus === "ACTIVE" && isPaidPlan) {
        mrr += sub.plan.price;
        convertedPrimaryShopIds.add(sub.shopId);
        if (sub.billingCycle === "ANNUAL") {
          annualPaidCount += 1;
        } else {
          monthlyPaidCount += 1;
        }
      } else if (liveStatus === "GRACE_PERIOD" && isPaidPlan) {
        convertedPrimaryShopIds.add(sub.shopId);
      }

      trialCandidates.push({
        shopId: sub.shop.id,
        shopName: sub.shop.name,
        ownerName: sub.shop.ownerName,
        phone: sub.shop.phone,
        countryCode: sub.shop.countryCode,
        planCode: sub.plan.code,
        planName: sub.plan.name,
        liveStatus,
        endDate: sub.endDate,
        salesCount: primarySalesCounts.get(sub.shopId) ?? 0,
        productsCount: primaryProductCounts.get(sub.shopId) ?? 0,
      });
    }

    // Process successful payments for conversions, monthly treasury & 6-month trend
    const currentMonthPayments: PaymentRecordForAnalytics[] = [];
    const sixMonthsPayments: Array<{ amount: number; effectiveDate: Date }> = [];
    let collectedThisMonth = 0;
    let collectedPreviousMonth = 0;

    for (const payment of successfulPayments) {
      const effectiveDate = payment.paidAt ?? payment.createdAt;
      const relatedShopId = payment.subscription?.shopId ?? payment.shopOwner?.shopId;
      if (relatedShopId) {
        convertedPrimaryShopIds.add(shopToPrimaryId.get(relatedShopId) ?? relatedShopId);
      }

      if (effectiveDate >= windows.currentMonthStart) {
        collectedThisMonth += payment.amount;
        currentMonthPayments.push({
          amount: payment.amount,
          provider: payment.provider,
          effectiveDate,
        });
      } else if (effectiveDate >= windows.previousMonthStart) {
        collectedPreviousMonth += payment.amount;
      }

      if (effectiveDate >= windows.sixMonthsStart) {
        sixMonthsPayments.push({
          amount: payment.amount,
          effectiveDate,
        });
      }
    }

    const { expiringSoonCount, expiringSoonShops } = extractExpiringTrials(
      trialCandidates,
      now,
      3,
      10,
    );

    const totalPrimaryShops = primaryShops.length;
    const primaryShopIdsSet = new Set(primaryShops.map((s) => s.id));
    let withAtLeastOneProduct = 0;
    let withAtLeastOneSale = 0;
    let activeLast7DaysCount = 0;

    for (const primaryId of primaryShopIdsSet) {
      if ((primaryProductCounts.get(primaryId) ?? 0) > 0) withAtLeastOneProduct += 1;
      if ((primarySalesCounts.get(primaryId) ?? 0) > 0) withAtLeastOneSale += 1;
      if (activeLast7DaysPrimaryIds.has(primaryId)) activeLast7DaysCount += 1;
    }

    const convertedShopsCount = Array.from(convertedPrimaryShopIds).filter((id) =>
      primaryShopIdsSet.has(id),
    ).length;

    const shopIdsWithSalesSet = new Set(
      Array.from(primarySalesCounts.entries())
        .filter(([, count]) => count > 0)
        .map(([id]) => id),
    );
    const dormantShopsCount = countDormantShops(
      primaryShops,
      shopIdsWithSalesSet,
      windows.threeDaysAgo,
    );

    const totalActivePaid = monthlyPaidCount + annualPaidCount;
    const gmvThisMonth = Math.round(salesThisMonthAgg._sum.totalAmount ?? 0);
    const gmvPreviousMonth = Math.round(salesPreviousMonthAgg._sum.totalAmount ?? 0);
    const userActivityMetrics = computeActiveUserMetrics(
      now,
      recentActiveUsers,
      userActivityTracker.getRecentUserIds(ONLINE_WINDOW_MS),
      ONLINE_WINDOW_MS,
    );

    return {
      generatedAt: now.toISOString(),
      trials: {
        activeTrialsCount,
        expiringSoonCount,
        expiringSoonShops,
        convertedShopsCount,
        eligibleShopsCount: totalPrimaryShops,
        conversionRate: roundRate(convertedShopsCount, totalPrimaryShops),
      },
      activation: {
        totalPrimaryShops,
        withAtLeastOneProduct,
        withAtLeastOneSale,
        productActivationRate: roundRate(withAtLeastOneProduct, totalPrimaryShops),
        saleActivationRate: roundRate(withAtLeastOneSale, totalPrimaryShops),
        activeLast7DaysCount,
        activeLast7DaysRate: roundRate(activeLast7DaysCount, totalPrimaryShops),
        dormantShopsCount,
      },
      treasury: {
        collectedThisMonth,
        collectedPreviousMonth,
        monthOverMonthDeltaPct: computeDeltaPct(collectedThisMonth, collectedPreviousMonth),
        paymentsCountThisMonth: currentMonthPayments.length,
        mrr,
        arr: mrr * 12,
        byProvider: aggregateProviderBreakdown(currentMonthPayments),
        byBillingCycle: {
          MONTHLY: monthlyPaidCount,
          ANNUAL: annualPaidCount,
          annualSharePct: roundRate(annualPaidCount, totalActivePaid),
        },
      },
      monthlyTrend: buildSixMonthTrend(
        now,
        primaryShops.map((s) => s.createdAt),
        sixMonthsPayments,
        6,
      ),
      platformActivity: {
        salesCountThisMonth: salesThisMonthAgg._count._all,
        gmvThisMonth,
        salesCountPreviousMonth: salesPreviousMonthAgg._count._all,
        gmvPreviousMonth,
        gmvDeltaPct: computeDeltaPct(gmvThisMonth, gmvPreviousMonth),
        activeUsersCount,
        ...userActivityMetrics,
        totalShopsCount: allShops.length,
      },
    };
  },
};
