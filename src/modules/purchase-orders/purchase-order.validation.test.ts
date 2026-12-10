import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PackagingUnit,
  PurchaseOrderStatus,
} from "../../database/prisma/generated/prisma/enums.js";
import {
  canModifyPurchaseOrder,
  suggestRestockQuantity,
  validatePurchaseOrderItems,
  validateReceiveItems,
} from "./purchase-order.validation.js";

describe("purchase-order validation helpers", () => {
  it("suggests realistic restock quantities in pieces or packs", () => {
    // Stock 0, seuil 5, pièce -> cible 10 pièces
    assert.equal(suggestRestockQuantity(0, 5, 1), 10);
    // Stock 3, seuil 5, pièce -> cible 10, manque 7
    assert.equal(suggestRestockQuantity(3, 5, 1), 7);
    // Stock 12, seuil 24, carton de 12 -> cible 48, manque 36 -> 3 cartons
    assert.equal(suggestRestockQuantity(12, 24, 12), 3);
  });

  it("normalizes valid purchase order items and rejects duplicates or invalid quantities", () => {
    const items = validatePurchaseOrderItems([
      { productId: 1, quantity: 5, unitType: "CARTON", unitCost: 12000 },
      { productId: 2, quantity: 10, unitType: "PIECE" },
    ]);
    assert.equal(items.length, 2);
    assert.equal(items[0].unitType, PackagingUnit.CARTON);
    assert.equal(items[1].unitCost, null);

    assert.throws(() => validatePurchaseOrderItems([]));
    assert.throws(() =>
      validatePurchaseOrderItems([
        { productId: 1, quantity: 0, unitType: "PIECE" },
      ]),
    );
    assert.throws(() =>
      validatePurchaseOrderItems([
        { productId: 1, quantity: 2, unitType: "PIECE" },
        { productId: 1, quantity: 3, unitType: "PIECE" },
      ]),
    );
  });

  it("validates receive items and requires at least one positive received quantity", () => {
    const received = validateReceiveItems([
      { itemId: 10, receivedQuantity: 4, unitCost: 5000 },
      { itemId: 11, receivedQuantity: 0 },
    ]);
    assert.equal(received.length, 2);
    assert.equal(received[0].receivedQuantity, 4);

    assert.throws(() =>
      validateReceiveItems([{ itemId: 10, receivedQuantity: 0 }]),
    );
    assert.throws(() =>
      validateReceiveItems([{ itemId: 10, receivedQuantity: -1 }]),
    );
  });

  it("checks editable purchase order statuses accurately", () => {
    assert.equal(canModifyPurchaseOrder(PurchaseOrderStatus.DRAFT), true);
    assert.equal(canModifyPurchaseOrder(PurchaseOrderStatus.ORDERED), true);
    assert.equal(canModifyPurchaseOrder(PurchaseOrderStatus.RECEIVED), false);
    assert.equal(canModifyPurchaseOrder(PurchaseOrderStatus.CANCELLED), false);
  });
});
