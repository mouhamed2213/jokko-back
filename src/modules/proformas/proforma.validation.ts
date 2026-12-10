import { PackagingUnit, ProformaStatus } from "../../database/prisma/generated/prisma/enums.js";
import { parsePackagingUnit } from "../../helpers/packaging.js";
import { BadRequestError } from "../../utils/errors.js";

export type ProformaItemInput = {
  productId: number;
  quantity: number;
  unitPrice?: number;
  soldUnit?: PackagingUnit;
};

export type NormalizedProformaItemInput = {
  productId: number;
  quantity: number;
  unitPrice?: number;
  soldUnit?: PackagingUnit;
};

export type ProformaPayload = {
  clientId?: number | null;
  customerName?: string | null;
  customerPhone?: string | null;
  validUntil?: string | null;
  note?: string | null;
  status?: ProformaStatus;
  items: ProformaItemInput[];
};

const EDITABLE_STATUSES: ProformaStatus[] = [
  ProformaStatus.DRAFT,
  ProformaStatus.SENT,
];

const ALLOWED_MANUAL_STATUSES: ProformaStatus[] = [
  ProformaStatus.DRAFT,
  ProformaStatus.SENT,
  ProformaStatus.CANCELLED,
];

export function validateProformaItems(
  items: unknown,
): NormalizedProformaItemInput[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw new BadRequestError(
      "La proforma doit contenir au moins un article.",
    );
  }

  return items.map((raw, idx) => {
    const item = raw as Record<string, unknown>;
    const productId = Number(item?.productId);
    const quantity = Number(item?.quantity);
    const hasCustomPrice =
      item?.unitPrice !== undefined &&
      item?.unitPrice !== null &&
      item?.unitPrice !== "";
    const unitPrice = hasCustomPrice ? Number(item.unitPrice) : undefined;

    if (!Number.isInteger(productId) || productId <= 0) {
      throw new BadRequestError(`Article #${idx + 1} : produit invalide.`);
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new BadRequestError(
        `Article #${idx + 1} : la quantité doit être un entier positif.`,
      );
    }
    if (
      unitPrice !== undefined &&
      (!Number.isFinite(unitPrice) || unitPrice < 0)
    ) {
      throw new BadRequestError(
        `Article #${idx + 1} : le prix unitaire doit être positif.`,
      );
    }

    const soldUnit = item?.soldUnit
      ? parsePackagingUnit(item.soldUnit)
      : undefined;

    return {
      productId,
      quantity,
      ...(unitPrice !== undefined ? { unitPrice } : {}),
      ...(soldUnit ? { soldUnit } : {}),
    };
  });
}

export function parseValidUntilDate(raw?: string | null): Date | null {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return null;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestError("Date de validité invalide.");
  }
  return parsed;
}

export function validateManualProformaStatus(raw: unknown): ProformaStatus {
  const status = String(raw || "").toUpperCase() as ProformaStatus;
  if (!ALLOWED_MANUAL_STATUSES.includes(status)) {
    throw new BadRequestError(
      "Statut invalide. Valeurs autorisées : DRAFT, SENT ou CANCELLED.",
    );
  }
  return status;
}

export function isEditableProformaStatus(status: ProformaStatus): boolean {
  return EDITABLE_STATUSES.includes(status);
}

/**
 * Calcule le statut effectif côté affichage (une proforma DRAFT/SENT dont
 * la date de validité est dépassée s'affiche comme EXPIRED sans casser la conversion manuelle).
 */
export function computeEffectiveProformaStatus(
  status: ProformaStatus,
  validUntil?: Date | null,
  now: Date = new Date(),
): ProformaStatus {
  if (
    (status === ProformaStatus.DRAFT || status === ProformaStatus.SENT) &&
    validUntil &&
    validUntil.getTime() < now.getTime()
  ) {
    return ProformaStatus.EXPIRED;
  }
  return status;
}
