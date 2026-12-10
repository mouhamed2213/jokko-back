import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ProformaStatus } from "../../database/prisma/generated/prisma/enums.js";
import {
  computeEffectiveProformaStatus,
  isEditableProformaStatus,
  parseValidUntilDate,
  validateManualProformaStatus,
  validateProformaItems,
} from "./proforma.validation.js";

describe("proforma validation helpers", () => {
  it("normalizes valid proforma items cleanly", () => {
    const items = validateProformaItems([
      { productId: 10, quantity: 2, unitPrice: 18000, soldUnit: "PIECE" },
      { productId: 12, quantity: 3 },
    ]);

    assert.equal(items.length, 2);
    assert.deepEqual(items[0], {
      productId: 10,
      quantity: 2,
      unitPrice: 18000,
      soldUnit: "PIECE",
    });
    assert.deepEqual(items[1], { productId: 12, quantity: 3 });
  });

  it("rejects empty items, invalid quantities, and negative prices", () => {
    assert.throws(() => validateProformaItems([]), /au moins un article/);
    assert.throws(
      () => validateProformaItems([{ productId: 1, quantity: 0 }]),
      /entier positif/,
    );
    assert.throws(
      () =>
        validateProformaItems([{ productId: 1, quantity: 2, unitPrice: -500 }]),
      /prix unitaire/,
    );
  });

  it("parses validUntil dates safely and rejects malformed dates", () => {
    assert.equal(parseValidUntilDate(null), null);
    assert.equal(parseValidUntilDate(""), null);
    const d = parseValidUntilDate("2026-12-31");
    assert.ok(d instanceof Date);
    assert.throws(() => parseValidUntilDate("not-a-date"), /Date de validité/);
  });

  it("validates allowed manual status transitions and editable states", () => {
    assert.equal(validateManualProformaStatus("SENT"), ProformaStatus.SENT);
    assert.equal(
      validateManualProformaStatus("cancelled"),
      ProformaStatus.CANCELLED,
    );
    assert.throws(
      () => validateManualProformaStatus("CONVERTED"),
      /Statut invalide/,
    );
    assert.equal(isEditableProformaStatus(ProformaStatus.DRAFT), true);
    assert.equal(isEditableProformaStatus(ProformaStatus.SENT), true);
    assert.equal(isEditableProformaStatus(ProformaStatus.CONVERTED), false);
    assert.equal(isEditableProformaStatus(ProformaStatus.CANCELLED), false);
  });

  it("computes effective EXPIRED status when validUntil is in the past", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    assert.equal(
      computeEffectiveProformaStatus(
        ProformaStatus.SENT,
        new Date("2026-12-09T23:59:59Z"),
        now,
      ),
      ProformaStatus.EXPIRED,
    );
    assert.equal(
      computeEffectiveProformaStatus(
        ProformaStatus.SENT,
        new Date("2026-12-20T00:00:00Z"),
        now,
      ),
      ProformaStatus.SENT,
    );
    assert.equal(
      computeEffectiveProformaStatus(
        ProformaStatus.CONVERTED,
        new Date("2026-12-01T00:00:00Z"),
        now,
      ),
      ProformaStatus.CONVERTED,
    );
  });
});
