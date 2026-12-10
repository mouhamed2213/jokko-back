import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildCashCloseEmailTemplate,
  computeCashDiscrepancy,
} from "./cash-close-report.service.js";

describe("cash close report helpers", () => {
  it("computes cash discrepancy accurately for exact, shortage, surplus and null", () => {
    assert.equal(computeCashDiscrepancy(250000, null), null);
    assert.equal(computeCashDiscrepancy(250000, undefined), null);
    assert.equal(computeCashDiscrepancy(250000, 250000), 0);
    assert.equal(computeCashDiscrepancy(250000, 245000), -5000);
    assert.equal(computeCashDiscrepancy(250000, 252500), 2500);
  });

  it("renders cash close email with shortage alert, payment breakdown and XSS escaping", () => {
    const { subject, text, html } = buildCashCloseEmailTemplate({
      shopName: "Boutique <Diop & Fils>",
      openedAt: new Date("2026-12-10T08:00:00Z"),
      closedAt: new Date("2026-12-10T20:00:00Z"),
      openedBy: "Mamadou",
      closedBy: "Fatou",
      openingAmount: 50000,
      totalIn: 300000,
      totalOut: 20000,
      closingAmount: 330000,
      countedAmount: 325000,
      discrepancy: -5000,
      transactionCount: 14,
      note: "Rien à signaler",
      paymentMethodSummary: [
        { method: "CASH", label: "Espèces", totalIn: 180000, totalOut: 20000, net: 160000 },
        { method: "WAVE", label: "Wave", totalIn: 120000, totalOut: 0, net: 120000 },
      ],
      salesCount: 12,
      salesTotal: 345000,
      creditGranted: 45000,
      outOfStockCount: 1,
      lowStockCount: 2,
      stockAlerts: [{ name: "Riz 25kg", quantity: 0, alertThreshold: 5 }],
    });

    assert.match(subject, /\[Écart détecté\]/);
    assert.match(text, /Manque en caisse : -5 000 FCFA/);
    assert.match(text, /Wave : \+120 000 FCFA/);
    assert.match(text, /Riz 25kg : Rupture \(0\)/);
    assert.match(html, /Boutique &lt;Diop &amp; Fils&gt;/);
    assert.doesNotMatch(html, /<Diop/);
  });
});
