import {
  PackagingUnit,
  PurchaseOrderStatus,
} from "../../database/prisma/generated/prisma/enums.js";
import { parsePackagingUnit } from "../../helpers/packaging.js";
import { BadRequestError } from "../../utils/errors.js";

export type PurchaseOrderItemInput = {
  productId: number;
  quantity: number;
  unitType?: string;
  unitCost?: number;
};

export type NormalizedPurchaseOrderItem = {
  productId: number;
  quantity: number;
  unitType: PackagingUnit;
  unitCost: number | null;
};

export type ReceiveItemInput = {
  itemId: number;
  receivedQuantity: number;
  unitCost?: number;
};

export type NormalizedReceiveItem = {
  itemId: number;
  receivedQuantity: number;
  unitCost: number | null;
};

/**
 * Calcule une quantité suggérée réaliste à commander dans l'unité principale du produit
 * pour remonter confortablement au-dessus du seuil d'alerte (min 2x le seuil, ou 5 pièces).
 */
export function suggestRestockQuantity(
  currentStockPieces: number,
  alertThresholdPieces: number,
  unitsPerPack = 1,
): number {
  const safeStock = Math.max(0, Math.floor(currentStockPieces));
  const safeThreshold = Math.max(1, Math.floor(alertThresholdPieces));
  const packSize = Math.max(1, Math.floor(unitsPerPack));

  const targetPieces = Math.max(safeThreshold * 2, safeThreshold + packSize);
  const missingPieces = Math.max(1, targetPieces - safeStock);
  return Math.max(1, Math.ceil(missingPieces / packSize));
}

export function validatePurchaseOrderItems(
  rawItems: unknown,
): NormalizedPurchaseOrderItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new BadRequestError(
      "Veuillez sélectionner au moins un produit à réapprovisionner.",
    );
  }

  if (rawItems.length > 200) {
    throw new BadRequestError(
      "Un bon de réapprovisionnement ne peut pas dépasser 200 lignes.",
    );
  }

  const seen = new Set<string>();
  const normalized: NormalizedPurchaseOrderItem[] = [];

  for (const raw of rawItems) {
    const item = raw as Record<string, unknown>;
    const productId = Number(item?.productId);
    const quantity = Number(item?.quantity);
    const unitType = parsePackagingUnit(item?.unitType);
    const unitCost =
      item?.unitCost !== undefined &&
      item?.unitCost !== null &&
      item?.unitCost !== ""
        ? Number(item.unitCost)
        : null;

    if (!Number.isInteger(productId) || productId <= 0) {
      throw new BadRequestError("Produit invalide dans le réapprovisionnement.");
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new BadRequestError(
        "Chaque quantité commandée doit être un entier supérieur à zéro.",
      );
    }
    if (unitCost !== null && (!Number.isFinite(unitCost) || unitCost < 0)) {
      throw new BadRequestError(
        "Le coût unitaire doit être un nombre positif ou nul.",
      );
    }

    const key = `${productId}:${unitType}`;
    if (seen.has(key)) {
      throw new BadRequestError(
        "Un même produit avec la même unité ne peut pas apparaître deux fois.",
      );
    }
    seen.add(key);

    normalized.push({ productId, quantity, unitType, unitCost });
  }

  return normalized;
}

export function validateReceiveItems(
  rawItems: unknown,
): NormalizedReceiveItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new BadRequestError(
      "Veuillez préciser les quantités reçues pour la réception.",
    );
  }

  const normalized: NormalizedReceiveItem[] = [];
  let totalReceived = 0;

  for (const raw of rawItems) {
    const item = raw as Record<string, unknown>;
    const itemId = Number(item?.itemId);
    const receivedQuantity = Number(item?.receivedQuantity);
    const unitCost =
      item?.unitCost !== undefined &&
      item?.unitCost !== null &&
      item?.unitCost !== ""
        ? Number(item.unitCost)
        : null;

    if (!Number.isInteger(itemId) || itemId <= 0) {
      throw new BadRequestError("Ligne de commande invalide.");
    }
    if (!Number.isInteger(receivedQuantity) || receivedQuantity < 0) {
      throw new BadRequestError(
        "La quantité reçue doit être un entier positif ou nul.",
      );
    }
    if (unitCost !== null && (!Number.isFinite(unitCost) || unitCost < 0)) {
      throw new BadRequestError("Le coût unitaire doit être positif ou nul.");
    }

    totalReceived += receivedQuantity;
    normalized.push({ itemId, receivedQuantity, unitCost });
  }

  if (totalReceived <= 0) {
    throw new BadRequestError(
      "Au moins un article doit avoir une quantité reçue supérieure à zéro.",
    );
  }

  return normalized;
}

export function canModifyPurchaseOrder(status: PurchaseOrderStatus): boolean {
  return (
    status === PurchaseOrderStatus.DRAFT ||
    status === PurchaseOrderStatus.ORDERED
  );
}
