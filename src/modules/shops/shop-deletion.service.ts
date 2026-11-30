import bcrypt from "bcrypt";
import { logger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.js";
import { LOGO_BUCKET, PRODUCT_BUCKET } from "../../config/storage.config.js";
import { PaymentStatus } from "../../database/prisma/generated/prisma/enums.js";
import { logAuditAction } from "../../helpers/audit-logger.js";
import {
  assertDeletionConfirmation,
  computeDeletionScheduledDate,
  DELETION_GRACE_PERIOD_DAYS,
} from "../../helpers/legal.js";
import {
  invalidateShopStatusCache,
  SHOP_STATUS,
} from "../../helpers/shop-status.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../utils/errors.js";
import { UploadService } from "../uploads/upload.service.js";

type Actor = { actorId: number; actorName: string };

/**
 * Cycle de vie de suppression de boutique en 2 étapes :
 * 1) Demande par le propriétaire -> statut PENDING_DELETION (accès coupé, délai de grâce de 30 jours).
 * 2) Purge définitive à J+30 (automatique) ou déclenchée par le Super Admin ->
 *    supprime toutes les données commerciales + fichiers Supabase Storage,
 *    tout en préservant les enregistrements `Payment` d'abonnement (obligations comptables OHADA).
 */
export const ShopDeletionService = {
  requestDeletion: async (
    shopId: number,
    userId: number,
    payload: { password?: string; confirmation?: string; reason?: string },
  ) => {
    if (!payload.password) {
      throw new BadRequestError("Le mot de passe actuel est obligatoire.");
    }
    assertDeletionConfirmation(payload.confirmation);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, shopId: true, role: true, password: true },
    });
    if (!user || user.role !== "ADMIN") {
      throw new ForbiddenError(
        "Seul l'administrateur propriétaire peut demander la suppression de cette boutique.",
      );
    }

    const isOwnerOfShop =
      user.shopId === shopId ||
      !!(await prisma.shopOwner.findFirst({
        where: { userId, shopId },
        select: { id: true },
      }));
    if (!isOwnerOfShop) {
      throw new ForbiddenError(
        "Vous n'avez pas l'autorisation de supprimer cette boutique.",
      );
    }

    const isPasswordValid = await bcrypt.compare(
      payload.password,
      user.password,
    );
    if (!isPasswordValid) {
      throw new UnauthorizedError("Mot de passe incorrect.");
    }

    const shop = await prisma.shop.findUnique({
      where: { id: shopId },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        secondaryShops: { select: { id: true } },
      },
    });
    if (!shop) {
      throw new NotFoundError("Boutique introuvable");
    }

    if (shop.status === SHOP_STATUS.PENDING_DELETION) {
      throw new ConflictError(
        "Une demande de suppression est déjà en cours pour cette boutique.",
      );
    }

    const now = new Date();
    const deletionScheduledAt = computeDeletionScheduledDate(now);
    const reason =
      typeof payload.reason === "string" && payload.reason.trim().length > 0
        ? payload.reason.trim().slice(0, 500)
        : null;

    const allShopIds = [shop.id, ...shop.secondaryShops.map((s) => s.id)];

    await prisma.$transaction(async (tx) => {
      await tx.shop.updateMany({
        where: { id: { in: allShopIds } },
        data: {
          status: SHOP_STATUS.PENDING_DELETION,
          deletionRequestedAt: now,
          deletionScheduledAt,
          deletionReason: reason,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorName: user.name,
          action: "SHOP_DELETION_REQUESTED",
          targetType: "Shop",
          targetId: shop.id,
          details: {
            name: shop.name,
            email: shop.email,
            affectedShopCount: allShopIds.length,
            deletionScheduledAt: deletionScheduledAt.toISOString(),
            reason,
          },
        },
      });
    });

    for (const id of allShopIds) {
      invalidateShopStatusCache(id);
    }

    logger.info(
      `⏳ Suppression programmée — shopId=${shop.id} ("${shop.name}"), purge prévue le ${deletionScheduledAt.toISOString()}`,
    );

    return {
      status: SHOP_STATUS.PENDING_DELETION,
      deletionRequestedAt: now,
      deletionScheduledAt,
      gracePeriodDays: DELETION_GRACE_PERIOD_DAYS,
      affectedShopCount: allShopIds.length,
    };
  },

  cancelDeletion: async (shopId: number, actor: Actor) => {
    const shop = await prisma.shop.findUnique({
      where: { id: shopId },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        primaryShop: { select: { id: true, name: true, status: true } },
        secondaryShops: { select: { id: true, status: true } },
      },
    });
    if (!shop) {
      throw new NotFoundError("Boutique introuvable");
    }
    if (shop.status !== SHOP_STATUS.PENDING_DELETION) {
      throw new ConflictError(
        "Cette boutique n'est pas en attente de suppression.",
      );
    }
    if (shop.primaryShop?.status === SHOP_STATUS.PENDING_DELETION) {
      throw new ConflictError(
        `Annulez d'abord la suppression de la boutique principale : ${shop.primaryShop.name}`,
      );
    }

    const pendingSecondaryIds = shop.secondaryShops
      .filter((s) => s.status === SHOP_STATUS.PENDING_DELETION)
      .map((s) => s.id);
    const idsToRestore = [shop.id, ...pendingSecondaryIds];

    await prisma.shop.updateMany({
      where: {
        id: { in: idsToRestore },
        status: SHOP_STATUS.PENDING_DELETION,
      },
      data: {
        status: SHOP_STATUS.ACTIVE,
        deletionRequestedAt: null,
        deletionScheduledAt: null,
        deletionReason: null,
      },
    });

    for (const id of idsToRestore) {
      invalidateShopStatusCache(id);
    }

    await logAuditAction({
      ...actor,
      action: "CANCEL_SHOP_DELETION",
      targetType: "Shop",
      targetId: shop.id,
      details: {
        name: shop.name,
        email: shop.email,
        restoredShopCount: idsToRestore.length,
      },
    });

    return {
      id: shop.id,
      name: shop.name,
      status: SHOP_STATUS.ACTIVE,
      restoredShopCount: idsToRestore.length,
    };
  },

  /**
   * Purge définitive d'une boutique en statut PENDING_DELETION.
   * Préserve les paiements d'abonnement (table `payments`) en détachant `shopOwnerId` et `subscriptionId`
   * pour respecter les obligations comptables (OHADA) et l'intégrité du CA Super Admin.
   */
  purgePermanently: async (
    shopId: number,
    actor?: Actor,
    options?: { requirePendingStatus?: boolean; confirmationName?: string },
  ) => {
    const requirePending = options?.requirePendingStatus ?? true;

    const shop = await prisma.shop.findUnique({
      where: { id: shopId },
      select: {
        id: true,
        name: true,
        status: true,
        logoUrl: true,
        invoiceStampUrl: true,
        secondaryShops: { select: { id: true, logoUrl: true, invoiceStampUrl: true } },
      },
    });
    if (!shop) {
      throw new NotFoundError("Boutique introuvable");
    }
    if (requirePending && shop.status !== SHOP_STATUS.PENDING_DELETION) {
      throw new ConflictError(
        "Seule une boutique en attente de suppression (PENDING_DELETION) peut être purgée définitivement.",
      );
    }
    if (
      !requirePending &&
      shop.status !== SHOP_STATUS.PENDING_DELETION &&
      options?.confirmationName?.trim() !== shop.name
    ) {
      throw new BadRequestError(
        "Pour supprimer définitivement une boutique active ou archivée, saisissez exactement son nom.",
      );
    }

    const secondaryIds = shop.secondaryShops.map((s) => s.id);
    const allShopIds = [shop.id, ...secondaryIds];

    const logoPaths = [
      shop.logoUrl,
      shop.invoiceStampUrl,
      ...shop.secondaryShops.flatMap((s) => [s.logoUrl, s.invoiceStampUrl]),
    ].filter((p): p is string => typeof p === "string" && p.trim().length > 0);

    const productsWithImages = await prisma.product.findMany({
      where: { shopId: { in: allShopIds }, imageUrl: { not: null } },
      select: { imageUrl: true },
    });
    const productImagePaths = productsWithImages
      .map((p) => p.imageUrl)
      .filter((p): p is string => typeof p === "string" && p.trim().length > 0);

    let preservedPaymentCount = 0;

    await prisma.$transaction(async (tx) => {
      const owners = await tx.shopOwner.findMany({
        where: { shopId: { in: allShopIds } },
        select: { id: true },
      });
      const ownerIds = owners.map((o) => o.id);

      const subscriptions = await tx.subscription.findMany({
        where: {
          OR: [
            { shopId: { in: allShopIds } },
            ...(ownerIds.length > 0 ? [{ shopOwnerId: { in: ownerIds } }] : []),
          ],
        },
        select: { id: true },
      });
      const subscriptionIds = subscriptions.map((s) => s.id);

      if (ownerIds.length > 0 || subscriptionIds.length > 0) {
        const paymentWhere = {
          OR: [
            ...(ownerIds.length > 0
              ? [{ shopOwnerId: { in: ownerIds } }]
              : []),
            ...(subscriptionIds.length > 0
              ? [{ subscriptionId: { in: subscriptionIds } }]
              : []),
          ],
        };

        // Annuler les éventuels paiements encore en attente avant détachement
        await tx.payment.updateMany({
          where: {
            ...paymentWhere,
            status: PaymentStatus.PENDING,
          },
          data: {
            status: PaymentStatus.CANCELLED,
          },
        });

        // Détacher les paiements pour les conserver en comptabilité (OHADA)
        const detached = await tx.payment.updateMany({
          where: paymentWhere,
          data: {
            shopOwnerId: null,
            subscriptionId: null,
          },
        });
        preservedPaymentCount = detached.count;
      }

      if (subscriptionIds.length > 0) {
        await tx.subscription.deleteMany({
          where: { id: { in: subscriptionIds } },
        });
      }

      if (ownerIds.length > 0) {
        await tx.shopOwner.deleteMany({
          where: { id: { in: ownerIds } },
        });
      }

      if (secondaryIds.length > 0) {
        await tx.shop.deleteMany({
          where: { id: { in: secondaryIds } },
        });
      }

      await tx.shop.delete({
        where: { id: shop.id },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor?.actorId ?? 0,
          actorName: actor?.actorName ?? "Système (Purge automatique J+30)",
          action: "SHOP_PURGED_PERMANENTLY",
          targetType: "Shop",
          targetId: shop.id,
          details: {
            deletedShopCount: allShopIds.length,
            preservedPaymentCount,
            deletedLogoCount: logoPaths.length,
            deletedProductImageCount: productImagePaths.length,
          },
        },
      });
    });

    for (const id of allShopIds) {
      invalidateShopStatusCache(id);
    }

    await Promise.all([
      UploadService.deleteFiles(LOGO_BUCKET, logoPaths),
      UploadService.deleteFiles(PRODUCT_BUCKET, productImagePaths),
    ]);

    logger.info(
      `🗑️ Purge définitive terminée — shopId=${shop.id} (${allShopIds.length} boutique(s), ${preservedPaymentCount} paiement(s) conservé(s) en compta, ${logoPaths.length} logo(s), ${productImagePaths.length} image(s))`,
    );

    return {
      purgedShopId: shop.id,
      deletedShopCount: allShopIds.length,
      preservedPaymentCount,
    };
  },

  /**
   * Job planifié : purge toutes les boutiques dont `deletionScheduledAt` est dépassée.
   */
  processScheduledDeletions: async () => {
    const now = new Date();
    const dueShops = await prisma.shop.findMany({
      where: {
        status: SHOP_STATUS.PENDING_DELETION,
        deletionScheduledAt: { lte: now },
        // Traite d'abord les boutiques principales / autonomes (qui purgent leurs secondaires)
        OR: [
          { primaryShopId: null },
          { primaryShop: { status: { not: SHOP_STATUS.PENDING_DELETION } } },
        ],
      },
      select: { id: true },
    });

    let purged = 0;
    for (const shop of dueShops) {
      try {
        await ShopDeletionService.purgePermanently(shop.id, undefined, {
          requirePendingStatus: true,
        });
        purged += 1;
      } catch (error) {
        logger.error(
          `Échec de la purge automatique pour shopId=${shop.id}`,
          error,
        );
      }
    }

    return { checked: dueShops.length, purged };
  },
};
