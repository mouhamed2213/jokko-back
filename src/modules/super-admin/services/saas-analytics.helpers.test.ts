import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregateProviderBreakdown,
  buildSixMonthTrend,
  computeActiveUserMetrics,
  computeDaysRemaining,
  computeDeltaPct,
  countDormantShops,
  extractExpiringTrials,
  formatMonthKey,
  getAnalyticsDateWindows,
  roundRate,
} from "./saas-analytics.helpers.js";

test("roundRate handles zero denominator and caps at 100%", () => {
  assert.equal(roundRate(0, 0), 0);
  assert.equal(roundRate(5, 0), 0);
  assert.equal(roundRate(1, 3), 33.3);
  assert.equal(roundRate(12, 10), 100);
});

test("computeDeltaPct handles zero baseline and negative/positive variations", () => {
  assert.equal(computeDeltaPct(0, 0), null);
  assert.equal(computeDeltaPct(50_000, 0), 100);
  assert.equal(computeDeltaPct(150_000, 100_000), 50);
  assert.equal(computeDeltaPct(80_000, 100_000), -20);
});

test("getAnalyticsDateWindows calculates exact UTC month boundaries", () => {
  const now = new Date("2026-12-18T14:30:00.000Z");
  const windows = getAnalyticsDateWindows(now);

  assert.equal(windows.currentMonthStart.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(windows.previousMonthStart.toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(windows.sixMonthsStart.toISOString(), "2026-07-01T00:00:00.000Z");
  assert.equal(formatMonthKey(windows.sixMonthsStart), "2026-07");
});

test("extractExpiringTrials keeps only active TRIAL within J-3 sorted by soonest expiry", () => {
  const now = new Date("2026-12-18T12:00:00.000Z");

  const result = extractExpiringTrials(
    [
      {
        shopId: 1,
        shopName: "Boutique Expire 3j",
        ownerName: "Awa",
        phone: "+221771111111",
        countryCode: "SN",
        planCode: "PRO",
        planName: "Pro",
        liveStatus: "TRIAL",
        endDate: new Date("2026-12-21T10:00:00.000Z"),
        salesCount: 8,
        productsCount: 25,
      },
      {
        shopId: 2,
        shopName: "Boutique Demain",
        ownerName: "Moussa",
        phone: "+221772222222",
        countryCode: "SN",
        planCode: "BASIC",
        planName: "Starter",
        liveStatus: "TRIAL",
        endDate: new Date("2026-12-19T06:00:00.000Z"),
        salesCount: 0,
        productsCount: 4,
      },
      {
        shopId: 3,
        shopName: "Boutique Lointaine (10j)",
        ownerName: "Ibou",
        phone: "+221773333333",
        countryCode: "SN",
        planCode: "PRO",
        planName: "Pro",
        liveStatus: "TRIAL",
        endDate: new Date("2026-12-28T12:00:00.000Z"),
        salesCount: 2,
        productsCount: 10,
      },
      {
        shopId: 4,
        shopName: "Déjà Payante",
        ownerName: "Fatou",
        phone: "+221774444444",
        countryCode: "CI",
        planCode: "PRO",
        planName: "Pro",
        liveStatus: "ACTIVE",
        endDate: new Date("2026-12-19T12:00:00.000Z"),
        salesCount: 40,
        productsCount: 90,
      },
      {
        shopId: 5,
        shopName: "Déjà Expirée",
        ownerName: "Oumar",
        phone: "+221775555555",
        countryCode: "SN",
        planCode: "PRO",
        planName: "Pro",
        liveStatus: "TRIAL",
        endDate: new Date("2026-12-17T12:00:00.000Z"),
        salesCount: 1,
        productsCount: 5,
      },
    ],
    now,
    3,
    10,
  );

  assert.equal(result.expiringSoonCount, 2);
  assert.equal(result.expiringSoonShops.length, 2);
  assert.equal(result.expiringSoonShops[0].shopId, 2);
  assert.equal(result.expiringSoonShops[0].daysRemaining, 1);
  assert.equal(result.expiringSoonShops[1].shopId, 1);
  assert.equal(result.expiringSoonShops[1].daysRemaining, 3);
  assert.equal(computeDaysRemaining(new Date("2026-12-18T11:00:00.000Z"), now), 0);
});

test("aggregateProviderBreakdown splits WAVE, ORANGE_MONEY, and merges OTHER/IN_APP", () => {
  const result = aggregateProviderBreakdown([
    { amount: 15_000, provider: "WAVE", effectiveDate: new Date() },
    { amount: 25_000, provider: "WAVE", effectiveDate: new Date() },
    { amount: 12_000, provider: "ORANGE_MONEY", effectiveDate: new Date() },
    { amount: 5_000, provider: "OTHER", effectiveDate: new Date() },
    { amount: 3_000, provider: "IN_APP", effectiveDate: new Date() },
  ]);

  assert.deepEqual(result, {
    WAVE: 40_000,
    ORANGE_MONEY: 12_000,
    OTHER: 8_000,
  });
});

test("buildSixMonthTrend builds 6 continuous monthly buckets even with sparse data", () => {
  const now = new Date("2026-12-18T12:00:00.000Z");
  const trend = buildSixMonthTrend(
    now,
    [
      new Date("2026-07-10T10:00:00.000Z"),
      new Date("2026-12-02T10:00:00.000Z"),
      new Date("2026-12-15T10:00:00.000Z"),
      new Date("2026-05-01T10:00:00.000Z"), // outside window
    ],
    [
      { amount: 15_000, effectiveDate: new Date("2026-10-05T10:00:00.000Z") },
      { amount: 25_000, effectiveDate: new Date("2026-12-08T10:00:00.000Z") },
    ],
  );

  assert.equal(trend.length, 6);
  assert.deepEqual(
    trend.map((t) => t.monthKey),
    ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"],
  );
  assert.deepEqual(
    trend.map((t) => t.label),
    ["Juil", "Aoû", "Sep", "Oct", "Nov", "Déc"],
  );
  assert.equal(trend[0].newShops, 1);
  assert.equal(trend[1].newShops, 0);
  assert.equal(trend[3].paidConversions, 1);
  assert.equal(trend[3].revenueCollected, 15_000);
  assert.equal(trend[5].newShops, 2);
  assert.equal(trend[5].paidConversions, 1);
  assert.equal(trend[5].revenueCollected, 25_000);
});

test("countDormantShops counts only ACTIVE primary shops older than 3 days with 0 sales", () => {
  const threeDaysAgo = new Date("2026-12-15T12:00:00.000Z");
  const shopsWithSales = new Set<number>([1]);

  const count = countDormantShops(
    [
      { id: 1, status: "ACTIVE", createdAt: new Date("2026-12-01T00:00:00.000Z") }, // has sales
      { id: 2, status: "ACTIVE", createdAt: new Date("2026-12-10T00:00:00.000Z") }, // dormant
      { id: 3, status: "ACTIVE", createdAt: new Date("2026-12-17T00:00:00.000Z") }, // too recent (<3d)
      { id: 4, status: "ARCHIVED", createdAt: new Date("2026-12-01T00:00:00.000Z") }, // archived
    ],
    shopsWithSales,
    threeDaysAgo,
  );

  assert.equal(count, 1);
});

test("computeActiveUserMetrics deduplicates in-memory online users and DB lastActiveAt across windows", () => {
  const now = new Date("2026-12-18T12:00:00.000Z");
  const metrics = computeActiveUserMetrics(
    now,
    [
      { id: 1, lastActiveAt: new Date("2026-12-18T11:58:00.000Z") }, // 2 min ago (also in memory)
      { id: 2, lastActiveAt: new Date("2026-12-18T08:00:00.000Z") }, // 4h ago -> DAU/WAU/MAU
      { id: 3, lastActiveAt: new Date("2026-12-14T12:00:00.000Z") }, // 4d ago -> WAU/MAU
      { id: 4, lastActiveAt: new Date("2026-11-25T12:00:00.000Z") }, // 23d ago -> MAU only
      { id: 5, lastActiveAt: new Date("2026-10-01T12:00:00.000Z") }, // >30d ago -> excluded
      { id: 6, lastActiveAt: null },
    ],
    new Set<number>([1, 7]), // user 1 deduplicated, user 7 online in memory before DB flush
  );

  assert.deepEqual(metrics, {
    onlineNowUsersCount: 2, // users 1, 7
    dauUsersCount: 3,       // users 1, 7, 2
    wauUsersCount: 4,       // users 1, 7, 2, 3
    mauUsersCount: 5,       // users 1, 7, 2, 3, 4
  });
});
