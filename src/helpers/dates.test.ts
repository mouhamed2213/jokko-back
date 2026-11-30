import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ANNUAL_PRICE_MULTIPLIER,
  computePlanPrice,
  dateManagement,
} from "./dates.js";

describe("billing cycle & subscription dates helpers", () => {
  it("computes monthly and annual prices with 2 months free (x10)", () => {
    assert.equal(ANNUAL_PRICE_MULTIPLIER, 10);
    assert.equal(computePlanPrice(0, "ANNUAL"), 0);
    assert.equal(computePlanPrice(6500, "MONTHLY"), 6500);
    assert.equal(computePlanPrice(6500, "ANNUAL"), 65000);
    assert.equal(computePlanPrice(14000, "ANNUAL"), 140000);
    assert.equal(computePlanPrice(22000, "ANNUAL"), 220000);
  });

  it("adds 1 month for MONTHLY and 12 months for ANNUAL", () => {
    const base = new Date("2026-11-29T10:00:00.000Z");

    const monthly = dateManagement("MONTHLY", base);
    assert.equal(monthly.endSubscriptionSate.toISOString(), "2026-12-29T10:00:00.000Z");

    const annual = dateManagement("ANNUAL", base);
    assert.equal(annual.endSubscriptionSate.toISOString(), "2027-11-29T10:00:00.000Z");
  });
});
