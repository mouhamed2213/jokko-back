import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ShopBusinessType } from "../database/prisma/generated/prisma/enums.js";
import {
  getBusinessTypeMeta,
  parseBusinessType,
} from "./business-type.js";

describe("business-type helpers", () => {
  it("parses valid business types case-insensitively and defaults to GENERAL_STORE", () => {
    assert.equal(parseBusinessType(undefined), ShopBusinessType.GENERAL_STORE);
    assert.equal(parseBusinessType(""), ShopBusinessType.GENERAL_STORE);
    assert.equal(parseBusinessType("hardware"), ShopBusinessType.HARDWARE);
    assert.equal(parseBusinessType("SUPERMARKET"), ShopBusinessType.SUPERMARKET);
    assert.throws(() => parseBusinessType("INVALID_SECTOR"), /Type de boutique invalide/);
  });

  it("provides sector-tailored default categories and invoice templates", () => {
    const hw = getBusinessTypeMeta(ShopBusinessType.HARDWARE);
    assert.equal(hw.defaultInvoiceTemplate, "COMPACT");
    assert.ok(hw.defaultCategories.includes("Outillage"));

    const cosmetics = getBusinessTypeMeta(ShopBusinessType.COSMETICS);
    assert.equal(cosmetics.defaultInvoiceTemplate, "ELEGANT");
    assert.ok(cosmetics.defaultCategories.includes("Parfums"));
  });
});
