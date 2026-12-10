import type { Prisma } from "../../database/prisma/generated/prisma/client.js";
import {
  FeatureCode,
  PackagingUnit,
  PlanType,
  ProformaStatus,
} from "../../database/prisma/generated/prisma/enums.js";
import { prisma } from "../../config/prisma.js";
import { computePriceForUnit } from "../../helpers/packaging.js";
import type { PaymentSplitInput } from "../../helpers/payment-splits.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "../../utils/errors.js";
import { SaleService } from "../sales/sale.service.js";
import { PlanChecker } from "../subscriptions/plan-checker.service.js";
import {
  computeEffectiveProformaStatus,
  isEditableProformaStatus,
  parseValidUntilDate,
  validateManualProformaStatus,
  validateProformaItems,
  type ProformaPayload,
} from "./proforma.validation.js";

const PROFORMA_PLANS: PlanType[] = [PlanType.PRO, PlanType.PREMIUM];

async function assertProformaAccess(shopId: number, ownerId: number) {
  const subscription = await PlanChecker.plan(shopId, ownerId);
  const allowed =
    PROFORMA_PLANS.includes(subscription.plan.code) ||
    subscription.features.includes(FeatureCode.PROFORMA_INVOICES);

  if (!allowed) {
    throw new ForbiddenError(
      "Les factures Proforma sont disponibles à partir du plan Pro.",
    );
  }
  return subscription;
}

async function generateProformaNumber(
  tx: Prisma.TransactionClient,
  shopId: number,
  offset = 0,
): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `PRO-${year}-`;

  const last = await tx.proforma.findFirst({
    where: { shopId, proformaNumber: { startsWith: prefix } },
    orderBy: { proformaNumber: "desc" },
    select: { proformaNumber: true },
  });

  let nextSeq = 1;
  if (last?.proformaNumber) {
    const suffix = last.proformaNumber.slice(prefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed > 0 && suffix.length <= 8) {
      nextSeq = parsed + 1;
    } else {
      const countThisYear = await tx.proforma.count({
        where: { shopId, proformaNumber: { startsWith: prefix } },
      });
      nextSeq = countThisYear + 1;
    }
  }

  return `${prefix}${String(nextSeq + offset).padStart(5, "0")}`;
}

async function buildValidatedProformaLines(
  shopId: number,
  rawItems: ProformaPayload["items"],
) {
  const normalized = validateProformaItems(rawItems);
  const productIds = Array.from(new Set(normalized.map((i) => i.productId)));

  const products = await prisma.product.findMany({
    where: { shopId, id: { in: productIds }, isActive: true },
  });
  const productById = new Map(products.map((p) => [p.id, p]));

  let totalAmount = 0;
  const lines = normalized.map((item) => {
    const product = productById.get(item.productId);
    if (!product) {
      throw new NotFoundError(`Produit #${item.productId} introuvable.`);
    }

    const soldUnit: PackagingUnit = item.soldUnit ?? product.unitType;
    const isPackSale =
      soldUnit === product.unitType &&
      product.unitType !== PackagingUnit.PIECE &&
      product.unitsPerPack > 1;
    const unitsPerPack = isPackSale ? product.unitsPerPack : 1;

    const computed = computePriceForUnit(product, item.quantity, soldUnit);
    const soldUnitPrice =
      item.unitPrice !== undefined ? item.unitPrice : computed.price;
    const lineTotal = soldUnitPrice * item.quantity;
    const pieceQty = computed.piecesCount;
    const pieceUnitPrice = pieceQty > 0 ? lineTotal / pieceQty : soldUnitPrice;

    totalAmount += lineTotal;

    return {
      productId: product.id,
      productName: product.name,
      productImageUrl: product.imageUrl || null,
      quantity: pieceQty,
      unitPrice: pieceUnitPrice,
      soldUnit,
      soldQuantity: item.quantity,
      soldUnitPrice,
      totalAmount: lineTotal,
    };
  });

  return { lines, totalAmount };
}

function serializeProforma<
  T extends { status: ProformaStatus; validUntil: Date | null },
>(row: T) {
  return {
    ...row,
    effectiveStatus: computeEffectiveProformaStatus(row.status, row.validUntil),
  };
}

export const ProformaService = {
  list: async (
    shopId: number,
    ownerId: number,
    query: {
      search?: string;
      status?: string;
      page?: number;
      limit?: number;
    },
  ) => {
    await assertProformaAccess(shopId, ownerId);

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(50, Math.max(1, query.limit || 10));
    const skip = (page - 1) * limit;
    const search = (query.search || "").trim();
    const now = new Date();

    const where: Prisma.ProformaWhereInput = { shopId };

    if (query.status) {
      const upper = query.status.toUpperCase() as ProformaStatus;
      if (upper === ProformaStatus.EXPIRED) {
        where.status = { in: [ProformaStatus.DRAFT, ProformaStatus.SENT] };
        where.validUntil = { lt: now };
      } else if (Object.values(ProformaStatus).includes(upper)) {
        where.status = upper;
      }
    }

    if (search) {
      where.OR = [
        { proformaNumber: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { customerPhone: { contains: search, mode: "insensitive" } },
        { client: { name: { contains: search, mode: "insensitive" } } },
        { client: { phone: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [total, rows, allForStats] = await Promise.all([
      prisma.proforma.count({ where }),
      prisma.proforma.findMany({
        where,
        include: {
          client: true,
          user: { select: { id: true, name: true } },
          items: { include: { product: true } },
          convertedSale: {
            select: { id: true, invoiceNumber: true, status: true },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.proforma.findMany({
        where: { shopId },
        select: { status: true, totalAmount: true, validUntil: true },
      }),
    ]);

    const stats = allForStats.reduce(
      (acc, p) => {
        const eff = computeEffectiveProformaStatus(p.status, p.validUntil, now);
        acc.totalProformas += 1;
        if (eff === ProformaStatus.CONVERTED) {
          acc.convertedCount += 1;
          acc.convertedAmount += p.totalAmount;
        } else if (eff === ProformaStatus.DRAFT || eff === ProformaStatus.SENT) {
          acc.pendingCount += 1;
          acc.pendingAmount += p.totalAmount;
        }
        return acc;
      },
      {
        totalProformas: 0,
        pendingCount: 0,
        pendingAmount: 0,
        convertedCount: 0,
        convertedAmount: 0,
      },
    );

    return {
      data: rows.map(serializeProforma),
      stats,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  },

  getById: async (shopId: number, ownerId: number, id: number) => {
    await assertProformaAccess(shopId, ownerId);

    const proforma = await prisma.proforma.findFirst({
      where: { id, shopId },
      include: {
        client: true,
        user: { select: { id: true, name: true } },
        items: { include: { product: true } },
        convertedSale: {
          select: { id: true, invoiceNumber: true, status: true },
        },
      },
    });

    if (!proforma) {
      throw new NotFoundError("Facture proforma introuvable.");
    }

    return serializeProforma(proforma);
  },

  create: async (
    shopId: number,
    userId: number,
    ownerId: number,
    payload: ProformaPayload,
  ) => {
    await assertProformaAccess(shopId, ownerId);

    const validUntil = parseValidUntilDate(payload.validUntil);
    const initialStatus = payload.status
      ? validateManualProformaStatus(payload.status)
      : ProformaStatus.DRAFT;

    let resolvedClientId: number | null = null;
    let resolvedCustomerName = payload.customerName?.trim() || null;
    let resolvedCustomerPhone = payload.customerPhone?.trim() || null;

    if (payload.clientId) {
      const client = await prisma.client.findFirst({
        where: { id: Number(payload.clientId), shopId },
      });
      if (!client) {
        throw new NotFoundError("Client introuvable.");
      }
      resolvedClientId = client.id;
      resolvedCustomerName = resolvedCustomerName || client.name;
      resolvedCustomerPhone = resolvedCustomerPhone || client.phone;
    }

    const { lines, totalAmount } = await buildValidatedProformaLines(
      shopId,
      payload.items,
    );

    const created = await prisma.$transaction(async (tx) => {
      const proformaNumber = await generateProformaNumber(tx, shopId);
      return tx.proforma.create({
        data: {
          shopId,
          userId,
          clientId: resolvedClientId,
          proformaNumber,
          customerName: resolvedCustomerName,
          customerPhone: resolvedCustomerPhone,
          totalAmount,
          status: initialStatus,
          validUntil,
          note: payload.note?.trim() || null,
          items: { create: lines },
        },
        include: {
          client: true,
          user: { select: { id: true, name: true } },
          items: { include: { product: true } },
        },
      });
    });

    return serializeProforma(created);
  },

  update: async (
    shopId: number,
    ownerId: number,
    id: number,
    payload: ProformaPayload,
  ) => {
    await assertProformaAccess(shopId, ownerId);

    const existing = await prisma.proforma.findFirst({
      where: { id, shopId },
    });
    if (!existing) {
      throw new NotFoundError("Facture proforma introuvable.");
    }
    if (!isEditableProformaStatus(existing.status)) {
      throw new BadRequestError(
        "Impossible de modifier une proforma déjà convertie ou annulée.",
      );
    }

    const validUntil = parseValidUntilDate(payload.validUntil);

    let resolvedClientId: number | null = null;
    let resolvedCustomerName = payload.customerName?.trim() || null;
    let resolvedCustomerPhone = payload.customerPhone?.trim() || null;

    if (payload.clientId) {
      const client = await prisma.client.findFirst({
        where: { id: Number(payload.clientId), shopId },
      });
      if (!client) {
        throw new NotFoundError("Client introuvable.");
      }
      resolvedClientId = client.id;
      resolvedCustomerName = resolvedCustomerName || client.name;
      resolvedCustomerPhone = resolvedCustomerPhone || client.phone;
    }

    const { lines, totalAmount } = await buildValidatedProformaLines(
      shopId,
      payload.items,
    );

    const updated = await prisma.$transaction(async (tx) => {
      await tx.proformaItem.deleteMany({ where: { proformaId: id } });
      return tx.proforma.update({
        where: { id },
        data: {
          clientId: resolvedClientId,
          customerName: resolvedCustomerName,
          customerPhone: resolvedCustomerPhone,
          totalAmount,
          validUntil,
          note: payload.note?.trim() || null,
          ...(payload.status
            ? { status: validateManualProformaStatus(payload.status) }
            : {}),
          items: { create: lines },
        },
        include: {
          client: true,
          user: { select: { id: true, name: true } },
          items: { include: { product: true } },
        },
      });
    });

    return serializeProforma(updated);
  },

  updateStatus: async (
    shopId: number,
    ownerId: number,
    id: number,
    rawStatus: unknown,
  ) => {
    await assertProformaAccess(shopId, ownerId);

    const nextStatus = validateManualProformaStatus(rawStatus);
    const existing = await prisma.proforma.findFirst({
      where: { id, shopId },
    });
    if (!existing) {
      throw new NotFoundError("Facture proforma introuvable.");
    }
    if (existing.status === ProformaStatus.CONVERTED) {
      throw new BadRequestError(
        "Une proforma déjà convertie en vente ne peut plus changer de statut.",
      );
    }

    const updated = await prisma.proforma.update({
      where: { id },
      data: { status: nextStatus },
      include: {
        client: true,
        user: { select: { id: true, name: true } },
        items: { include: { product: true } },
      },
    });

    return serializeProforma(updated);
  },

  convertToSale: async (
    shopOwnerId: number,
    shopId: number,
    userId: number,
    userRole: string,
    id: number,
    paymentPayload: {
      paidAmount?: number;
      paymentMethod?: string;
      payments?: PaymentSplitInput[];
      note?: string;
    },
  ) => {
    await assertProformaAccess(shopId, shopOwnerId);

    const proforma = await prisma.proforma.findFirst({
      where: { id, shopId },
      include: { items: true },
    });

    if (!proforma) {
      throw new NotFoundError("Facture proforma introuvable.");
    }
    if (proforma.status === ProformaStatus.CONVERTED || proforma.convertedSaleId) {
      throw new BadRequestError(
        "Cette proforma a déjà été convertie en vente.",
      );
    }
    if (proforma.status === ProformaStatus.CANCELLED) {
      throw new BadRequestError(
        "Impossible de convertir une proforma annulée.",
      );
    }

    const missingProduct = proforma.items.find((item) => !item.productId);
    if (missingProduct) {
      throw new BadRequestError(
        `Le produit "${missingProduct.productName}" n'existe plus dans le catalogue.`,
      );
    }

    const saleItems = proforma.items.map((item) => ({
      productId: item.productId!,
      quantity: item.soldQuantity ?? item.quantity,
      unitPrice: item.soldUnitPrice ?? item.unitPrice,
      soldUnit: item.soldUnit,
    }));

    const note =
      paymentPayload.note?.trim() ||
      [proforma.note, `Convertie depuis ${proforma.proformaNumber}`]
        .filter(Boolean)
        .join(" — ");

    const sale = await SaleService.createSale(
      shopOwnerId,
      shopId,
      userId,
      userRole,
      proforma.clientId,
      proforma.customerName || undefined,
      paymentPayload.paidAmount,
      paymentPayload.paymentMethod,
      saleItems,
      note,
      paymentPayload.payments,
    );

    const updatedProforma = await prisma.proforma.update({
      where: { id: proforma.id },
      data: {
        status: ProformaStatus.CONVERTED,
        convertedSaleId: sale.id,
        convertedAt: new Date(),
      },
      include: {
        client: true,
        user: { select: { id: true, name: true } },
        items: { include: { product: true } },
        convertedSale: {
          select: { id: true, invoiceNumber: true, status: true },
        },
      },
    });

    return {
      proforma: serializeProforma(updatedProforma),
      sale,
    };
  },

  remove: async (shopId: number, ownerId: number, id: number) => {
    await assertProformaAccess(shopId, ownerId);

    const existing = await prisma.proforma.findFirst({
      where: { id, shopId },
    });
    if (!existing) {
      throw new NotFoundError("Facture proforma introuvable.");
    }
    if (existing.status === ProformaStatus.CONVERTED) {
      throw new BadRequestError(
        "Impossible de supprimer une proforma déjà convertie en vente.",
      );
    }

    await prisma.proforma.delete({ where: { id } });
  },
};
