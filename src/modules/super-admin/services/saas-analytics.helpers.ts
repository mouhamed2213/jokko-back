const MS_PER_DAY = 24 * 60 * 60 * 1000;

const FRENCH_SHORT_MONTHS = [
  "Jan",
  "Fév",
  "Mar",
  "Avr",
  "Mai",
  "Juin",
  "Juil",
  "Aoû",
  "Sep",
  "Oct",
  "Nov",
  "Déc",
] as const;

export interface ExpiringTrialShopItem {
  shopId: number;
  shopName: string;
  ownerName: string;
  phone: string;
  countryCode: string;
  planCode: string;
  planName: string;
  endDate: string;
  daysRemaining: number;
  salesCount: number;
  productsCount: number;
}

export interface MonthlyTrendPoint {
  monthKey: string;
  label: string;
  newShops: number;
  paidConversions: number;
  revenueCollected: number;
}

export interface TreasuryProviderBreakdown {
  WAVE: number;
  ORANGE_MONEY: number;
  OTHER: number;
}

export interface SuperAdminSaasAnalytics {
  generatedAt: string;
  trials: {
    activeTrialsCount: number;
    expiringSoonCount: number;
    expiringSoonShops: ExpiringTrialShopItem[];
    convertedShopsCount: number;
    eligibleShopsCount: number;
    conversionRate: number;
  };
  activation: {
    totalPrimaryShops: number;
    withAtLeastOneProduct: number;
    withAtLeastOneSale: number;
    productActivationRate: number;
    saleActivationRate: number;
    activeLast7DaysCount: number;
    activeLast7DaysRate: number;
    dormantShopsCount: number;
  };
  treasury: {
    collectedThisMonth: number;
    collectedPreviousMonth: number;
    monthOverMonthDeltaPct: number | null;
    paymentsCountThisMonth: number;
    mrr: number;
    arr: number;
    byProvider: TreasuryProviderBreakdown;
    byBillingCycle: {
      MONTHLY: number;
      ANNUAL: number;
      annualSharePct: number;
    };
  };
  monthlyTrend: MonthlyTrendPoint[];
  platformActivity: {
    salesCountThisMonth: number;
    gmvThisMonth: number;
    salesCountPreviousMonth: number;
    gmvPreviousMonth: number;
    gmvDeltaPct: number | null;
    activeUsersCount: number;
    onlineNowUsersCount: number;
    dauUsersCount: number;
    wauUsersCount: number;
    mauUsersCount: number;
    totalShopsCount: number;
  };
}

export interface AnalyticsDateWindows {
  currentMonthStart: Date;
  previousMonthStart: Date;
  sixMonthsStart: Date;
  sevenDaysAgo: Date;
  threeDaysAgo: Date;
  threeDaysAhead: Date;
}

export const getAnalyticsDateWindows = (now: Date = new Date()): AnalyticsDateWindows => {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();

  return {
    currentMonthStart: new Date(Date.UTC(year, month, 1, 0, 0, 0, 0)),
    previousMonthStart: new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0)),
    sixMonthsStart: new Date(Date.UTC(year, month - 5, 1, 0, 0, 0, 0)),
    sevenDaysAgo: new Date(now.getTime() - 7 * MS_PER_DAY),
    threeDaysAgo: new Date(now.getTime() - 3 * MS_PER_DAY),
    threeDaysAhead: new Date(now.getTime() + 3 * MS_PER_DAY),
  };
};

export const formatMonthKey = (date: Date): string => {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
};

export const roundRate = (numerator: number, denominator: number, decimals = 1): number => {
  if (denominator <= 0 || numerator <= 0) return 0;
  const factor = 10 ** decimals;
  return Math.min(100, Math.round((numerator / denominator) * 100 * factor) / factor);
};

export const computeDeltaPct = (current: number, previous: number): number | null => {
  if (previous <= 0) {
    return current > 0 ? 100 : null;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
};

export const computeDaysRemaining = (endDate: Date, now: Date): number => {
  const diff = endDate.getTime() - now.getTime();
  if (diff <= 0) return 0;
  return Math.ceil(diff / MS_PER_DAY);
};

export interface ExpiringTrialCandidate {
  shopId: number;
  shopName: string;
  ownerName: string;
  phone: string;
  countryCode: string;
  planCode: string;
  planName: string;
  liveStatus: string;
  endDate: Date | null;
  salesCount: number;
  productsCount: number;
}

export const extractExpiringTrials = (
  candidates: ExpiringTrialCandidate[],
  now: Date,
  windowDays = 3,
  limit = 10,
): { expiringSoonCount: number; expiringSoonShops: ExpiringTrialShopItem[] } => {
  const maxEnd = now.getTime() + windowDays * MS_PER_DAY;
  const nowMs = now.getTime();

  const matching = candidates
    .filter((item) => {
      if (item.liveStatus !== "TRIAL" || !item.endDate) return false;
      const endMs = item.endDate.getTime();
      return endMs >= nowMs && endMs <= maxEnd;
    })
    .sort((a, b) => a.endDate!.getTime() - b.endDate!.getTime());

  return {
    expiringSoonCount: matching.length,
    expiringSoonShops: matching.slice(0, limit).map((item) => ({
      shopId: item.shopId,
      shopName: item.shopName,
      ownerName: item.ownerName,
      phone: item.phone,
      countryCode: item.countryCode,
      planCode: item.planCode,
      planName: item.planName,
      endDate: item.endDate!.toISOString(),
      daysRemaining: computeDaysRemaining(item.endDate!, now),
      salesCount: item.salesCount,
      productsCount: item.productsCount,
    })),
  };
};

export interface PaymentRecordForAnalytics {
  amount: number;
  provider: string;
  effectiveDate: Date;
}

export const aggregateProviderBreakdown = (
  payments: PaymentRecordForAnalytics[],
): TreasuryProviderBreakdown => {
  const breakdown: TreasuryProviderBreakdown = {
    WAVE: 0,
    ORANGE_MONEY: 0,
    OTHER: 0,
  };

  for (const payment of payments) {
    const amount = Number.isFinite(payment.amount) ? payment.amount : 0;
    if (payment.provider === "WAVE") {
      breakdown.WAVE += amount;
    } else if (payment.provider === "ORANGE_MONEY") {
      breakdown.ORANGE_MONEY += amount;
    } else {
      breakdown.OTHER += amount;
    }
  }

  return breakdown;
};

export const buildSixMonthTrend = (
  now: Date,
  shopCreatedDates: Date[],
  payments: Array<{ amount: number; effectiveDate: Date }>,
  monthsCount = 6,
): MonthlyTrendPoint[] => {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();

  const buckets = new Map<string, MonthlyTrendPoint>();
  const orderedKeys: string[] = [];

  for (let offset = monthsCount - 1; offset >= 0; offset -= 1) {
    const bucketDate = new Date(Date.UTC(year, month - offset, 1, 0, 0, 0, 0));
    const key = formatMonthKey(bucketDate);
    const label = FRENCH_SHORT_MONTHS[bucketDate.getUTCMonth()];
    orderedKeys.push(key);
    buckets.set(key, {
      monthKey: key,
      label,
      newShops: 0,
      paidConversions: 0,
      revenueCollected: 0,
    });
  }

  for (const createdAt of shopCreatedDates) {
    const key = formatMonthKey(createdAt);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.newShops += 1;
    }
  }

  for (const payment of payments) {
    const key = formatMonthKey(payment.effectiveDate);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.paidConversions += 1;
      bucket.revenueCollected += Number.isFinite(payment.amount) ? payment.amount : 0;
    }
  }

  return orderedKeys.map((key) => buckets.get(key)!);
};

export const countDormantShops = (
  primaryShops: Array<{ id: number; status: string; createdAt: Date }>,
  shopIdsWithSales: ReadonlySet<number>,
  threeDaysAgo: Date,
): number => {
  let count = 0;
  for (const shop of primaryShops) {
    if (
      shop.status === "ACTIVE" &&
      shop.createdAt.getTime() <= threeDaysAgo.getTime() &&
      !shopIdsWithSales.has(shop.id)
    ) {
      count += 1;
    }
  }
  return count;
};

export interface ActiveUserMetrics {
  onlineNowUsersCount: number;
  dauUsersCount: number;
  wauUsersCount: number;
  mauUsersCount: number;
}

export const computeActiveUserMetrics = (
  now: Date,
  dbUsers: Array<{ id: number; lastActiveAt: Date | null }>,
  inMemoryOnlineUserIds: ReadonlySet<number>,
  onlineWindowMs = 5 * 60 * 1000,
): ActiveUserMetrics => {
  const nowMs = now.getTime();
  const onlineCutoff = nowMs - onlineWindowMs;
  const dauCutoff = nowMs - MS_PER_DAY;
  const wauCutoff = nowMs - 7 * MS_PER_DAY;
  const mauCutoff = nowMs - 30 * MS_PER_DAY;

  const onlineIds = new Set<number>(inMemoryOnlineUserIds);
  const dauIds = new Set<number>(inMemoryOnlineUserIds);
  const wauIds = new Set<number>(inMemoryOnlineUserIds);
  const mauIds = new Set<number>(inMemoryOnlineUserIds);

  for (const user of dbUsers) {
    if (!user.lastActiveAt) continue;
    const ts = user.lastActiveAt.getTime();
    if (ts >= onlineCutoff) onlineIds.add(user.id);
    if (ts >= dauCutoff) dauIds.add(user.id);
    if (ts >= wauCutoff) wauIds.add(user.id);
    if (ts >= mauCutoff) mauIds.add(user.id);
  }

  return {
    onlineNowUsersCount: onlineIds.size,
    dauUsersCount: dauIds.size,
    wauUsersCount: wauIds.size,
    mauUsersCount: mauIds.size,
  };
};
