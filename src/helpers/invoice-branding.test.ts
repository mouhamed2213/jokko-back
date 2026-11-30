import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertCanCustomizeInvoice,
  assertCanUseInvoiceStamp,
  canCustomizeInvoice,
  canUseInvoiceStamp,
  validateInvoiceSettings,
} from "./invoice-branding.js";
import { BadRequestError, ForbiddenError } from "../utils/errors.js";

describe("invoice branding helpers", () => {
  it("gates customization to paid plans (BASIC, PRO, PREMIUM) and stamp to PRO/PREMIUM", () => {
    assert.equal(canCustomizeInvoice("FREE"), false);
    assert.equal(canCustomizeInvoice("BASIC"), true);
    assert.equal(canCustomizeInvoice("PRO"), true);
    assert.equal(canCustomizeInvoice("PREMIUM"), true);

    assert.equal(canUseInvoiceStamp("FREE"), false);
    assert.equal(canUseInvoiceStamp("BASIC"), false);
    assert.equal(canUseInvoiceStamp("PRO"), true);
    assert.equal(canUseInvoiceStamp("PREMIUM"), true);

    assert.throws(() => assertCanCustomizeInvoice("FREE"), ForbiddenError);
    assert.throws(() => assertCanUseInvoiceStamp("BASIC"), ForbiddenError);
    assert.doesNotThrow(() => assertCanUseInvoiceStamp("PRO"));
  });

  it("validates invoice template, hex color, footer length and booleans", () => {
    const valid = validateInvoiceSettings({
      invoiceTemplate: "modern",
      invoicePrimaryColor: "#1E3A8A",
      invoiceFooterText: "  Merci pour votre confiance  ",
      invoiceShowLogo: true,
      invoiceShowSignatureBox: true,
    });

    assert.equal(valid.invoiceTemplate, "MODERN");
    assert.equal(valid.invoicePrimaryColor, "#1e3a8a");
    assert.equal(valid.invoiceFooterText, "Merci pour votre confiance");
    assert.equal(valid.invoiceShowLogo, true);
    assert.equal(valid.invoiceShowSignatureBox, true);

    const elegant = validateInvoiceSettings({ invoiceTemplate: "elegant" });
    assert.equal(elegant.invoiceTemplate, "ELEGANT");

    assert.throws(
      () => validateInvoiceSettings({ invoiceTemplate: "FANCY" }),
      BadRequestError,
    );
    assert.throws(
      () => validateInvoiceSettings({ invoicePrimaryColor: "red" }),
      BadRequestError,
    );
    assert.throws(
      () => validateInvoiceSettings({ invoiceFooterText: "a".repeat(301) }),
      BadRequestError,
    );
  });
});
