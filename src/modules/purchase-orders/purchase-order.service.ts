import type { Prisma } from "../../database/prisma/generated/prisma/client.js";
import {
  FeatureCode,
  PackagingUnit,
  PlanType,
  PurchaseOrderStatus,
} from "../../database/prisma/generated/prisma/enums.js";
import { prisma } from "../../config/prisma.js";
import { getUnitLabel } from "../../helpers/packaging.js";
import {
  normalizePaymentSplits,
  type PaymentSplitInput,
} from "../../helpers/payment-splits.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "../../utils/errors.js";
import { PlanChecker } from "../subscriptions/plan-checker.service.js";
import {
  canModifyPurchaseOrder,
  suggestRestockQuantity,
  validatePurchaseOrderItems,
  validateReceiveItems,
  type PurchaseOrderItemInput,
  type ReceiveItemInput,
} from "./purchase-order.validation.js";

const PURCHASE_ORDER_PLANS: PlanType[] = [PlanType.PRO, PlanType.PREMIUM];

async function assertPurchaseOrderAccess(shopId: number, ownerId: number) {
  const subscription = await PlanChecker.plan(shopId, ownerId);
  const allowed =
    PURCHASE_ORDER_PLANS.includes(subscription.plan.code) ||
    subscription.features.includes(FeatureCode.PURCHASE_ORDERS);

  if (!allowed) {
    throw new ForbiddenError(
      "Les commandes fournisseurs et réapprovisionnements groupés sont disponibles à partir du plan Pro.",
    );
  }
  return subscription;
}

async function generateOrderNumber(
  tx: Prisma.TransactionClient,
  shopId: number,
): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `CMD-${year}-`;
  const last = await tx.purchaseOrder.findFirst({
    where: { shopId, orderNumber: { startsWith: prefix } },
    orderBy: { orderNumber: "desc" },
    select: { orderNumber: true },
  });

  let nextSeq = 1;
  if (last?.orderNumber) {
    const parsed = Number.parseInt(last.orderNumber.slice(prefix.length), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      nextSeq = parsed + 1;
    }
  }

  return `${prefix}${String(nextSeq).padStart(4, "0")}`;
}

export type CreatePurchaseOrderPayload = {
  supplierId?: number | null;
  note?: string | null;
  status?: "DRAFT" | "ORDERED";
  items: PurchaseOrderItemInput[];
  receiveNow?: boolean;
  updatePurchasePrice?: boolean;
  createDebt?: boolean;
  deductFromCash?: boolean;
  paidAmount?: number;
  paymentMethod?: string;
  payments?: PaymentSplitInput[];
};

export type ReceivePurchaseOrderPayload = {
  items?: ReceiveItemInput[];
  updatePurchasePrice?: boolean;
  createDebt?: boolean;
  deductFromCash?: boolean;
  paidAmount?: number;
  paymentMethod?: string;
  payments?: PaymentSplitInput[];
  note?: string | null;
};

const ORDER_INCLUDE = {
  supplier: {
    select: { id: true, name: true, phone: true, email: true, address: true },
  },
  user: { select: { id: true, name: true } },
  supplierDebt: {
    select: {
      id: true,
      totalAmount: true,
      paidAmount: true,
      remaining: true,
      status: true,
    },
  },
  items: {
    include: {
      product: {
        select: {
          id: true,
          name: true,
          reference: true,
          barcode: true,
          quantity: true,
          alertThreshold: true,
          purchasePrice: true,
          packPurchasePrice: true,
          unitType: true,
          unitsPerPack: true,
        },
      },
    },
    orderBy: { id: "asc" as const },
  },
};

async function executeReceiveInTx(
  tx: Prisma.TransactionClient,
  params: {
    shopId: number;
    userId: number;
    orderId: number;
    orderNumber: string;
    supplierId: number | null;
    supplierName: string | null;
    items: Array<{
      id: number;
      productId: number;
      productName: string;
      unitType: PackagingUnit;
      unitsPerPack: number;
      quantity: number;
      unitCost: number;
    }>;
    receiveOverrides?: Map<
      number,
      { receivedQuantity: number; unitCost: number | null }
    >;
    updatePurchasePrice: boolean;
    createDebt: boolean;
    deductFromCash: boolean;
    paidAmount?: number;
    paymentMethod?: string;
    payments?: PaymentSplitInput[];
    note?: string | null;
  },
) {
  let finalTotalAmount = 0;

  for (const item of params.items) {
    const override = params.receiveOverrides?.get(item.id);
    const receivedQty = override ? override.receivedQuantity : item.quantity;
    const finalUnitCost =
      override && override.unitCost !== null ? override.unitCost : item.unitCost;
    const lineTotal = finalUnitCost * receivedQty;
    finalTotalAmount += lineTotal;

    await tx.purchaseOrderItem.update({
      where: { id: item.id },
      data: {
        receivedQuantity: receivedQty,
        unitCost: finalUnitCost,
        totalCost: lineTotal,
      },
    });

    if (receivedQty <= 0) continue;

    const multiplier =
      item.unitType === PackagingUnit.PIECE
        ? 1
        : Math.max(1, item.unitsPerPack);
    const qtyInPieces = receivedQty * multiplier;
    const unitCostPerPiece =
      finalUnitCost > 0 ? finalUnitCost / multiplier : null;

    // 1. Incrément atomique du stock (+ mise à jour optionnelle du prix d'achat)
    const productUpdateData: Prisma.ProductUpdateInput = {
      quantity: { increment: qtyInPieces },
    };

    if (params.updatePurchasePrice && finalUnitCost > 0) {
      if (item.unitType === PackagingUnit.PIECE) {
        productUpdateData.purchasePrice = Math.round(finalUnitCost * 100) / 100;
      } else {
        productUpdateData.packPurchasePrice =
          Math.round(finalUnitCost * 100) / 100;
        productUpdateData.purchasePrice =
          Math.round((finalUnitCost / multiplier) * 100) / 100;
      }
    }

    await tx.product.update({
      where: { id: item.productId },
      data: productUpdateData,
    });

    // 2. Mouvement de stock tracé
    const unitLabel = getUnitLabel(item.unitType);
    const movementNote = [
      `Réappro. ${params.orderNumber}`,
      `${receivedQty} ${unitLabel}`,
      params.note?.trim() || null,
    ]
      .filter(Boolean)
      .join(" — ");

    await tx.stockMovement.create({
      data: {
        shopId: params.shopId,
        productId: item.productId,
        userId: params.userId,
        supplierId: params.supplierId,
        type: "IN",
        quantity: qtyInPieces,
        unitCost: unitCostPerPiece,
        note: movementNote,
      },
    });
  }

  // 3. Paiements (simples ou mixtes Cash/Wave/OM)
  const { splits, totalPaid: paidTotal } = normalizePaymentSplits({
    payments: params.payments,
    amount: params.paidAmount,
    paymentMethod: params.paymentMethod,
    maxAmount: finalTotalAmount > 0 ? finalTotalAmount : undefined,
    allowZero: true,
  });

  const remaining = Math.max(0, finalTotalAmount - paidTotal);

  if (params.createDebt && remaining > 0 && !params.supplierId) {
    throw new BadRequestError(
      "Un fournisseur est obligatoire pour enregistrer un reste à payer en dette.",
    );
  }

  // 4. Sortie de caisse si payé depuis la caisse ouverte
  if (paidTotal > 0 && params.deductFromCash) {
    const openCash = await tx.cashRegister.findFirst({
      where: { shopId: params.shopId, status: "OPEN" },
      select: { id: true },
    });

    if (openCash) {
      for (const split of splits) {
        await tx.cashTransaction.create({
          data: {
            cashRegisterId: openCash.id,
            type: "OUT",
            amount: split.amount,
            paymentMethod: split.paymentMethod,
            label: `Réappro. ${params.orderNumber}${params.supplierName ? ` — ${params.supplierName}` : ""}`,
            reference: params.orderNumber,
          },
        });
      }
      await tx.cashRegister.update({
        where: { id: openCash.id },
        data: { totalOut: { increment: paidTotal } },
      });
    }
  }

  // 5. Une seule dette fournisseur pour tout le bon (si reste dû ou suivi dette activé)
  let supplierDebtId: number | null = null;
  if (params.createDebt && params.supplierId && finalTotalAmount > 0 && remaining > 0) {
    const debt = await tx.supplierDebt.create({
      data: {
        supplierId: params.supplierId,
        totalAmount: finalTotalAmount,
        paidAmount: paidTotal,
        remaining,
        status: paidTotal > 0 ? "PARTIAL" : "UNPAID",
        note: `Réapprovisionnement ${params.orderNumber}${params.note ? ` — ${params.note}` : ""}`,
      },
    });
    supplierDebtId = debt.id;

    for (const split of splits) {
      await tx.supplierPayment.create({
        data: {
          debtId: debt.id,
          amount: split.amount,
          paymentMethod: split.paymentMethod,
          note: `Acompte ${params.orderNumber}`,
        },
      });
    }
  }

  // 6. Clôture du bon de commande en RECEIVED
  return tx.purchaseOrder.update({
    where: { id: params.orderId },
    data: {
      status: PurchaseOrderStatus.RECEIVED,
      totalAmount: finalTotalAmount,
      paidAmount: paidTotal,
      receivedAt: new Date(),
      ...(supplierDebtId ? { supplierDebtId } : {}),
      ...(params.note !== undefined ? { note: params.note?.trim() || null } : {}),
    },
    include: ORDER_INCLUDE,
  });
}

export const PurchaseOrderService = {
  /**
   * Liste les produits en rupture ou sous le seuil d'alerte (`quantity <= alertThreshold`).
   * Accessible à tous les plans (permet aussi l'impression de la feuille A4 à cocher).
   */
  async getLowStockSuggestions(shopId: number) {
    const products = await prisma.product.findMany({
      where: { shopId, isActive: true },
      include: {
        category: { select: { id: true, name: true } },
        stockMovements: {
          where: { type: "IN", supplierId: { not: null } },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            supplier: { select: { id: true, name: true, phone: true } },
          },
        },
      },
      orderBy: [{ quantity: "asc" }, { name: "asc" }],
    });

    const lowStock = products
      .filter((p) => p.quantity <= p.alertThreshold)
      .map((p) => {
        const unitsPerPack = Math.max(1, p.unitsPerPack || 1);
        const unitType = p.unitType || PackagingUnit.PIECE;
        const suggestedQuantity = suggestRestockQuantity(
          p.quantity,
          p.alertThreshold,
          unitType === PackagingUnit.PIECE ? 1 : unitsPerPack,
        );
        const suggestedUnitCost =
          unitType === PackagingUnit.PIECE
            ? p.purchasePrice
            : (p.packPurchasePrice ?? p.purchasePrice * unitsPerPack);
        const lastSupplier = p.stockMovements[0]?.supplier ?? null;

        return {
          productId: p.id,
          name: p.name,
          reference: p.reference,
          barcode: p.barcode,
          categoryName: p.category?.name ?? null,
          quantity: p.quantity,
          alertThreshold: p.alertThreshold,
          isOutOfStock: p.quantity <= 0,
          unitType,
          unitsPerPack,
          purchasePrice: p.purchasePrice,
          packPurchasePrice: p.packPurchasePrice,
          suggestedQuantity,
          suggestedUnitCost,
          lastSupplier,
        };
      });

    return {
      totalCount: lowStock.length,
      outOfStockCount: lowStock.filter((i) => i.isOutOfStock).length,
      items: lowStock,
    };
  },

  async list(
    shopId: number,
    ownerId: number,
    filters: { status?: string; supplierId?: number; q?: string },
  ) {
    await assertPurchaseOrderAccess(shopId, ownerId);

    const where: Prisma.PurchaseOrderWhereInput = {
      shopId,
      ...(filters.status &&
      Object.values(PurchaseOrderStatus).includes(
        filters.status as PurchaseOrderStatus,
      )
        ? { status: filters.status as PurchaseOrderStatus }
        : {}),
      ...(filters.supplierId ? { supplierId: filters.supplierId } : {}),
      ...(filters.q?.trim()
        ? {
            OR: [
              {
                orderNumber: {
                  contains: filters.q.trim(),
                  mode: "insensitive",
                },
              },
              {
                supplier: {
                  name: { contains: filters.q.trim(), mode: "insensitive" },
                },
              },
              { note: { contains: filters.q.trim(), mode: "insensitive" } },
            ],
          }
        : {}),
    };

    return prisma.purchaseOrder.findMany({
      where,
      include: ORDER_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  },

  async getById(shopId: number, ownerId: number, id: number) {
    await assertPurchaseOrderAccess(shopId, ownerId);

    const order = await prisma.purchaseOrder.findFirst({
      where: { id, shopId },
      include: ORDER_INCLUDE,
    });
    if (!order) {
      throw new NotFoundError("Bon de réapprovisionnement introuvable.");
    }
    return order;
  },

  async create(
    shopId: number,
    userId: number,
    payload: CreatePurchaseOrderPayload,
  ) {
    await assertPurchaseOrderAccess(shopId, userId);

    const normalizedItems = validatePurchaseOrderItems(payload.items);
    const parsedSupplierId = payload.supplierId
      ? Number(payload.supplierId)
      : null;

    let supplierName: string | null = null;
    if (parsedSupplierId) {
      const supplier = await prisma.supplier.findFirst({
        where: { id: parsedSupplierId, shopId },
        select: { id: true, name: true },
      });
      if (!supplier) {
        throw new NotFoundError("Fournisseur introuvable.");
      }
      supplierName = supplier.name;
    }

    const productIds = Array.from(
      new Set(normalizedItems.map((i) => i.productId)),
    );
    const products = await prisma.product.findMany({
      where: { shopId, isActive: true, id: { in: productIds } },
      select: {
        id: true,
        name: true,
        unitType: true,
        unitsPerPack: true,
        purchasePrice: true,
        packPurchasePrice: true,
      },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    const preparedLines = normalizedItems.map((line) => {
      const product = productMap.get(line.productId);
      if (!product) {
        throw new NotFoundError(`Produit #${line.productId} introuvable.`);
      }
      const unitsPerPack =
        line.unitType === PackagingUnit.PIECE
          ? 1
          : Math.max(1, product.unitsPerPack || 1);
      const defaultCost =
        line.unitType === PackagingUnit.PIECE
          ? product.purchasePrice
          : (product.packPurchasePrice ?? product.purchasePrice * unitsPerPack);
      const unitCost = line.unitCost !== null ? line.unitCost : defaultCost;
      const totalCost = unitCost * line.quantity;

      return {
        productId: product.id,
        productName: product.name,
        unitType: line.unitType,
        unitsPerPack,
        quantity: line.quantity,
        unitCost,
        totalCost,
      };
    });

    const totalAmount = preparedLines.reduce((sum, l) => sum + l.totalCost, 0);
    const initialStatus =
      payload.status === "ORDERED"
        ? PurchaseOrderStatus.ORDERED
        : PurchaseOrderStatus.DRAFT;

    return prisma.$transaction(async (tx) => {
      const orderNumber = await generateOrderNumber(tx, shopId);
      const created = await tx.purchaseOrder.create({
        data: {
          shopId,
          userId,
          supplierId: parsedSupplierId,
          orderNumber,
          status: initialStatus,
          orderedAt: initialStatus === PurchaseOrderStatus.ORDERED ? new Date() : null,
          totalAmount,
          note: payload.note?.trim() || null,
          items: {
            create: preparedLines,
          },
        },
        include: ORDER_INCLUDE,
      });

      if (payload.receiveNow) {
        return executeReceiveInTx(tx, {
          shopId,
          userId,
          orderId: created.id,
          orderNumber: created.orderNumber,
          supplierId: parsedSupplierId,
          supplierName,
          items: created.items,
          updatePurchasePrice: payload.updatePurchasePrice ?? true,
          createDebt: payload.createDebt ?? false,
          deductFromCash: payload.deductFromCash ?? true,
          paidAmount: payload.paidAmount,
          paymentMethod: payload.paymentMethod,
          payments: payload.payments,
          note: payload.note,
        });
      }

      return created;
    });
  },

  async markOrdered(shopId: number, ownerId: number, id: number) {
    await assertPurchaseOrderAccess(shopId, ownerId);

    const existing = await prisma.purchaseOrder.findFirst({
      where: { id, shopId },
      select: { id: true, status: true },
    });
    if (!existing) {
      throw new NotFoundError("Bon de réapprovisionnement introuvable.");
    }
    if (existing.status === PurchaseOrderStatus.RECEIVED) {
      throw new BadRequestError("Ce réapprovisionnement a déjà été réceptionné.");
    }
    if (existing.status === PurchaseOrderStatus.CANCELLED) {
      throw new BadRequestError("Impossible de commander un bon annulé.");
    }

    return prisma.purchaseOrder.update({
      where: { id },
      data: {
        status: PurchaseOrderStatus.ORDERED,
        orderedAt: new Date(),
      },
      include: ORDER_INCLUDE,
    });
  },

  async receive(
    shopId: number,
    userId: number,
    id: number,
    payload: ReceivePurchaseOrderPayload,
  ) {
    await assertPurchaseOrderAccess(shopId, userId);

    const existing = await prisma.purchaseOrder.findFirst({
      where: { id, shopId },
      include: {
        supplier: { select: { id: true, name: true } },
        items: true,
      },
    });
    if (!existing) {
      throw new NotFoundError("Bon de réapprovisionnement introuvable.");
    }
    if (!canModifyPurchaseOrder(existing.status)) {
      throw new BadRequestError(
        "Seul un bon en brouillon ou commandé peut être réceptionné.",
      );
    }

    let receiveOverrides:
      | Map<number, { receivedQuantity: number; unitCost: number | null }>
      | undefined;

    if (payload.items && payload.items.length > 0) {
      const normalized = validateReceiveItems(payload.items);
      receiveOverrides = new Map(
        normalized.map((i) => [
          i.itemId,
          { receivedQuantity: i.receivedQuantity, unitCost: i.unitCost },
        ]),
      );
    }

    return prisma.$transaction((tx) =>
      executeReceiveInTx(tx, {
        shopId,
        userId,
        orderId: existing.id,
        orderNumber: existing.orderNumber,
        supplierId: existing.supplierId,
        supplierName: existing.supplier?.name ?? null,
        items: existing.items,
        receiveOverrides,
        updatePurchasePrice: payload.updatePurchasePrice ?? true,
        createDebt: payload.createDebt ?? false,
        deductFromCash: payload.deductFromCash ?? true,
        paidAmount: payload.paidAmount,
        paymentMethod: payload.paymentMethod,
        payments: payload.payments,
        note: payload.note ?? existing.note,
      }),
    );
  },

  async cancel(shopId: number, ownerId: number, id: number) {
    await assertPurchaseOrderAccess(shopId, ownerId);

    const existing = await prisma.purchaseOrder.findFirst({
      where: { id, shopId },
      select: { id: true, status: true },
    });
    if (!existing) {
      throw new NotFoundError("Bon de réapprovisionnement introuvable.");
    }
    if (!canModifyPurchaseOrder(existing.status)) {
      throw new BadRequestError(
        "Un réapprovisionnement déjà réceptionné ou annulé ne peut plus être annulé.",
      );
    }

    return prisma.purchaseOrder.update({
      where: { id },
      data: { status: PurchaseOrderStatus.CANCELLED },
      include: ORDER_INCLUDE,
    });
  },
};
