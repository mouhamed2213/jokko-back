import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isValidInternationalPhone,
  validateShopSettings,
} from "./shop-settings.js";
import { BadRequestError } from "../utils/errors.js";

describe("shop settings validation", () => {
  it("validates international phone numbers (Senegal, UEMOA, international)", () => {
    assert.equal(isValidInternationalPhone("+221 78 296 43 86"), true);
    assert.equal(isValidInternationalPhone("77 123 45 67"), true);
    assert.equal(isValidInternationalPhone("+225 07 08 09 10 11"), true);
    assert.equal(isValidInternationalPhone("+33 6 12 34 56 78"), true);

    assert.equal(isValidInternationalPhone("12345"), false);
    assert.equal(isValidInternationalPhone("abc 77 123 45 67"), false);
    assert.equal(isValidInternationalPhone("1234567890123456"), false);
  });

  it("normalizes and validates full shop settings payload", () => {
    const valid = validateShopSettings({
      name: "  Boutique Teranga  ",
      ownerName: "  Fatou Diallo ",
      phone: " +221  77 123 45 67 ",
      address: " Dakar, Plateau ",
      ninea: " 004123456 2g3 ",
      rccm: " sn dkr 2026 a 12345 ",
    });

    assert.equal(valid.name, "Boutique Teranga");
    assert.equal(valid.ownerName, "Fatou Diallo");
    assert.equal(valid.phone, "+221 77 123 45 67");
    assert.equal(valid.address, "Dakar, Plateau");
    assert.equal(valid.ninea, "004123456 2G3");
    assert.equal(valid.rccm, "SN DKR 2026 A 12345");
  });

  it("rejects empty names, bad phones, invalid NINEA or RCCM", () => {
    assert.throws(
      () =>
        validateShopSettings({
          name: " ",
          ownerName: "Fatou",
          phone: "+221 77 123 45 67",
        }),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateShopSettings({
          name: "Boutique",
          ownerName: "Fatou",
          phone: "not-a-phone",
        }),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateShopSettings({
          name: "Boutique",
          ownerName: "Fatou",
          phone: "+221 77 123 45 67",
          ninea: "123",
        }),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateShopSettings({
          name: "Boutique",
          ownerName: "Fatou",
          phone: "+221 77 123 45 67",
          rccm: "INVALID@RCCM!",
        }),
      BadRequestError,
    );
  });
});
