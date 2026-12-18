import { isBlockedStatus } from "../../helpers/shop-status.js";
import {
  assertTermsAccepted,
  CURRENT_TERMS_VERSION,
} from "../../helpers/legal.js";
import {
  assertCanCustomizeInvoice,
  assertCanUseInvoiceStamp,
  validateInvoiceSettings,
  type InvoiceSettingsInput,
} from "../../helpers/invoice-branding.js";
import { validateShopSettings } from "../../helpers/shop-settings.js";
import { ShopDeletionService } from "./shop-deletion.service.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { logger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.js";

import {
  CurrentShopType,
  PlanType,
  ShopBusinessType,
  SubscriptionStatus,
} from "../../database/prisma/generated/prisma/enums.js";
import {
  getBusinessTypeMeta,
  parseBusinessType,
} from "../../helpers/business-type.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../utils/errors.js";
import { env } from "../../config/env-config.js";
import {
  cleanPath,
  getFullStorageUrl,
  validateFile,
} from "../../utils/file-upload.js";
import { LOGO_BUCKET, PRODUCT_BUCKET } from "../../config/storage.config.js";
import { UploadService } from "../uploads/upload.service.js";
import { AccountAuthService } from "../email/account-auth.service.js";
import { SubscriptionLifecycleService } from "../subscriptions/subscription-lifecycle.service.js";

const VALID_COUNTRY_CODES = new Set([
  "SN",
  "CI",
  "ML",
  "BF",
  "BJ",
  "TG",
  "NE",
  "GW",
  "OTHER",
]);

function normalizeCountryCode(value?: string | null): string {
  if (!value) return "SN";
  const upper = value.trim().toUpperCase();
  return VALID_COUNTRY_CODES.has(upper) ? upper : "SN";
}

export const ShopService = {
  createShop: async (
    shopName: string,
    ownerName: string,
    email: string,
    phone: string,
    address: string | null,
    hashedPassword: string,
    planType: PlanType,
    businessType: ShopBusinessType = ShopBusinessType.GENERAL_STORE,
    countryCode: string = "SN",
  ) => {
    try {
      const sectorMeta = getBusinessTypeMeta(businessType);
      const safeCountryCode = normalizeCountryCode(countryCode);
      let endDate: Date | null;
      let subscriptionStatus: SubscriptionStatus;

      // Tout forfait payant démarre par un essai gratuit strict de 14 jours (jamais 1 mois ni 1 an)
      if (planType !== "FREE") {
        endDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
        subscriptionStatus = "TRIAL";
      } else {
        endDate = null;
        subscriptionStatus = "ACTIVE";
      }

      const shop = await prisma.$transaction(async (tx) => {
        // Create shop
        const newShop = await tx.shop.create({
          data: {
            name: shopName,
            ownerName,
            email,
            phone: phone,
            address: address || null,
            countryCode: safeCountryCode,
            businessType,
            invoiceTemplate: sectorMeta.defaultInvoiceTemplate,
            currentShop: "PRIMARY",
          },
        });

        // Pré-créer les catégories produits adaptées au secteur d'activité
        if (sectorMeta.defaultCategories.length > 0) {
          await tx.category.createMany({
            data: sectorMeta.defaultCategories.map((categoryName) => ({
              shopId: newShop.id,
              name: categoryName,
            })),
          });
        }

        
        // Find existing plan
        const plan = await tx.plan.findUnique({
          where: {
            code: planType,
          },
        });
        
        if (!plan) {
          throw new NotFoundError("Plan not found");
        }
     
        // Create subscription

        const actor = await tx.user.create({
          data: {
            shopId: newShop.id,
            name: ownerName,
            email,
            password: hashedPassword,
            role: "ADMIN",
            termsAcceptedAt: new Date(),
            termsVersion: CURRENT_TERMS_VERSION,
          },
        });

        const owner = await tx.shopOwner.create({
          data: {
            userId: actor.id,
            shopId: newShop.id,
            phone: newShop.phone,
          },
        });



        await tx.subscription.create({
          data: {
            shopId: owner.shopId,
            shopOwnerId: owner.id,
            planId: plan.id,
            status: subscriptionStatus,
            endDate,
          },
        });

        return newShop;
      });
      return shop;
    } catch (e) {
      console.error("Error while creating a shop");
      throw e;
    }
  },

  createSecondaryShop: async (
    ownerId: number,
    actorId: number,
    shopData: {
      shopName: string;
      ownerName: string;
      address?: string;
      phone: string;
      email: string;
      manager?: { name: string; email: string; password: string } | null;
    },
  ) => {
    const [owner, actor] = await Promise.all([
      prisma.user.findUnique({
        where: { id: ownerId },
        include: {
          shop: {
            include: {
              subscriptions: {
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: 1,
                include: { plan: true },
              },
            },
          },
        },
      }),
      prisma.user.findUnique({
        where: { id: actorId },
        select: { id: true, shopId: true, role: true },
      }),
    ]);

    if (!owner) throw new NotFoundError("Propriétaire introuvable");
    if (!actor || actor.id !== ownerId || actor.shopId !== owner.shopId || actor.role !== "ADMIN") {
      throw new ForbiddenError("Seul le propriétaire principal peut créer une boutique secondaire");
    }

    const primarySubscription = owner.shop.subscriptions[0];
    if (!primarySubscription) {
      throw new NotFoundError("Abonnement de la boutique principale introuvable");
    }

    const plan = primarySubscription.plan;
    if (plan.code !== "PREMIUM" && plan.code !== "PRO") {
      throw new ForbiddenError("L'abonnement ne comprend pas l'option multi-boutique");
    }
    if (primarySubscription.status !== "ACTIVE") {
      throw new ForbiddenError("L'abonnement de la boutique principale doit être actif");
    }
    if (primarySubscription.endDate && primarySubscription.endDate <= new Date()) {
      throw new ForbiddenError("L'abonnement de la boutique principale a expiré");
    }

    const shopEmail = shopData.email.trim().toLowerCase();
    const managerEmail = shopData.manager?.email.trim().toLowerCase();
    const [existingShop, existingManager] = await Promise.all([
      prisma.shop.findUnique({ where: { email: shopEmail } }),
      managerEmail
        ? prisma.user.findUnique({ where: { email: managerEmail } })
        : Promise.resolve(null),
    ]);
    if (existingShop) throw new ConflictError("Une boutique utilise déjà cette adresse email");
    if (existingManager) throw new ConflictError("L'adresse email du responsable est déjà utilisée");

    const ownedShops = await prisma.shopOwner.count({ where: { userId: ownerId } });
    const maxStores = plan.maxStores ?? 1;
    if (ownedShops >= maxStores) {
      throw new ForbiddenError(`Limite de boutiques atteinte (${maxStores})`);
    }

    const secondaryBusinessType = parseBusinessType(
      (shopData as { businessType?: string }).businessType,
    );
    const secondaryCountryCode = normalizeCountryCode(
      (shopData as { countryCode?: string }).countryCode,
    );
    const secondarySectorMeta = getBusinessTypeMeta(secondaryBusinessType);

    return prisma.$transaction(async (tx) => {
      const shop = await tx.shop.create({
        data: {
          name: shopData.shopName.trim(),
          ownerName: shopData.ownerName.trim(),
          email: shopEmail,
          address: shopData.address?.trim() || null,
          countryCode: secondaryCountryCode,
          businessType: secondaryBusinessType,
          invoiceTemplate: secondarySectorMeta.defaultInvoiceTemplate,
          primaryShopId: owner.shopId,
          currentShop: CurrentShopType.SECONDARY,
          phone: shopData.phone.trim(),
        },
      });

      if (secondarySectorMeta.defaultCategories.length > 0) {
        await tx.category.createMany({
          data: secondarySectorMeta.defaultCategories.map((categoryName) => ({
            shopId: shop.id,
            name: categoryName,
          })),
        });
      }

      // Le responsable est facultatif : la boutique reste administrable par son propriétaire.
      if (shopData.manager) {
        await tx.user.create({
          data: {
            shopId: shop.id,
            name: shopData.manager.name.trim(),
            email: managerEmail!,
            password: shopData.manager.password,
            role: "ADMIN",
          },
        });
      }

      await tx.shopOwner.create({
        data: {
          userId: ownerId,
          shopId: shop.id,
          phone: shop.phone,
        },
      });

      return shop;
    });
  },

  find: async (email: string) => {
    try {
      return await prisma.shop.findUnique({ where: { email } });
    } catch (e) {
      console.error("Cannot find shop");
      throw e;
    }
  },

  // getShop
  getShops: async (ownerId: number) => {
    // check shop onwer
    const ownership = await prisma.shopOwner.findMany({
      where: { userId: ownerId },

      select: {
        shop: {
          select: {
            id: true,
            ownerName: true,
            name: true,
            address: true,
            logoUrl: true,
            currentShop: true,
            status: true,
            primaryShop: {
              select: {
                status: true,
                subscriptions: {
                  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                  take: 1,
                  select: { plan: { select: { code: true } } },
                },
              },
            },
            subscriptions: {
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: 1,
              select: { plan: { select: { code: true } } },
            },
          },
        },
      },
    });

    if (ownership.length <= 0) {
      throw new ForbiddenError("Access interdit");
    }

    const shops = ownership
      .filter(
        (s) =>
          !isBlockedStatus(s.shop.status) &&
          !isBlockedStatus(s.shop.primaryShop?.status),
      )
      .map((s) => ({
      id: s.shop.id,
      shopOwner: ownerId,
      actorName: s.shop.ownerName,
      name: s.shop.name,
      plan: s.shop.primaryShop
        ? s.shop.primaryShop.subscriptions[0]?.plan.code ?? "FREE"
        : s.shop.subscriptions[0]?.plan.code ?? "FREE",
      address: s.shop.address,
      logoUrl:  getFullStorageUrl(LOGO_BUCKET, s.shop.logoUrl),
      currentShop: s.shop.currentShop,
      }));

    return shops;
  },

  // Le propriétaire principal change de contexte avec ses propres identifiants.
  switchShop: async (
    shopOwnerId: number,
    shopData: { password: string; targetShopId: number },
  ) => {
    const owner = await prisma.user.findUnique({
      where: { id: shopOwnerId },
      select: { id: true, shopId: true, name: true, email: true, password: true, role: true, isActive: true },
    });

    if (!owner || !owner.isActive || owner.role !== "ADMIN") {
      throw new ForbiddenError("Compte propriétaire non autorisé");
    }

    const targetShop = await prisma.shop.findUnique({
      where: { id: shopData.targetShopId },
      include: {
        primaryShop: { select: { id: true, status: true } },
        subscriptions: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
          select: { plan: { select: { code: true } } },
        },
      },
    });
    if (!targetShop) throw new NotFoundError("Boutique introuvable");
    if (targetShop.id !== owner.shopId && targetShop.primaryShopId !== owner.shopId) {
      throw new ForbiddenError("Cette boutique n'appartient pas à votre réseau");
    }

    const ownership = await prisma.shopOwner.findFirst({
      where: { userId: owner.id, shopId: targetShop.id },
      select: { id: true },
    });
    if (!ownership) throw new ForbiddenError("Accès non autorisé");

    if (isBlockedStatus(targetShop.status) || isBlockedStatus(targetShop.primaryShop?.status)) {
      throw new ForbiddenError("Cette boutique ou sa boutique principale est archivée");
    }

    const billingShop = targetShop.primaryShopId
      ? await prisma.shop.findUnique({
          where: { id: targetShop.primaryShopId },
          include: {
            subscriptions: {
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: 1,
              select: { plan: { select: { code: true } } },
            },
          },
        })
      : targetShop;
    const inheritedPlanCode = billingShop?.subscriptions[0]?.plan.code;
    if (!inheritedPlanCode) throw new NotFoundError("Abonnement de la boutique principale introuvable");

    const isPasswordValid = await bcrypt.compare(shopData.password, owner.password);
    if (!isPasswordValid) throw new ForbiddenError("Mot de passe incorrect");

    const token = jwt.sign(
      {
        ownerId: owner.id,
        userId: owner.id,
        shopId: targetShop.id,
        planType: inheritedPlanCode,
        role: owner.role,
        email: owner.email,
        ...(targetShop.id !== owner.shopId ? { accessMode: "OWNER" as const } : {}),
      },
      env.secret.jwt,
      { expiresIn: "1d" },
    );

    return {
      token,
      user: {
        id: owner.id,
        name: owner.name,
        email: owner.email,
        role: owner.role,
        plan: inheritedPlanCode,
        shopId: targetShop.id,
        shopName: targetShop.name,
      },
    };
  },

  registerPrimaryShop: async (payload: {
    shopName?: string;
    ownerName?: string;
    email?: string;
    phone?: string;
    address?: string;
    adminPassword?: string;
    currentShop?: string;
    planType?: PlanType;
    businessType?: string;
    countryCode?: string;
    acceptedTerms?: boolean;
  }) => {
    const {
      shopName,
      ownerName,
      email,
      phone,
      address,
      adminPassword,
      currentShop,
      planType,
      businessType,
      countryCode,
      acceptedTerms,
    } = payload;

    if (!shopName || !ownerName || !email || !adminPassword || !planType) {
      throw new BadRequestError("Champs obligatoires manquants");
    }

    assertTermsAccepted(acceptedTerms);
    const parsedBusinessType = parseBusinessType(businessType);
    const parsedCountryCode = normalizeCountryCode(countryCode);

    const existingShop = await ShopService.find(email);
    if (existingShop && currentShop === "PRIMARY") {
      throw new BadRequestError("Une boutique avec cet email existe déjà");
    }

    const hashedPassword = await bcrypt.hash(adminPassword, 10);
    const shop = await ShopService.createShop(
      shopName,
      ownerName,
      email,
      phone || "",
      address || "",
      hashedPassword,
      planType,
      parsedBusinessType,
      parsedCountryCode,
    );

    const ownerAccount = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (ownerAccount) {
      try {
        await AccountAuthService.requestEmailVerification(
          "USER",
          ownerAccount.id,
        );
      } catch (emailError) {
        logger.error(
          "Boutique créée, mais email de vérification du propriétaire non envoyé",
          {
            userId: ownerAccount.id,
            error:
              emailError instanceof Error
                ? emailError.message
                : "Erreur inconnue",
          },
        );
      }
    }

    logger.info(`🏪 Nouvelle boutique créée — "${shopName}" — Email: ${email}`);
    return shop;
  },

  registerSecondaryShop: async (
    ownerId: number,
    userId: number,
    body: Record<string, any>,
  ) => {
    const { manager, ...shopData } = body;
    if (
      !shopData.shopName ||
      !shopData.ownerName ||
      !shopData.phone ||
      !shopData.email
    ) {
      throw new BadRequestError(
        "Nom, propriétaire, téléphone et email de la boutique sont obligatoires",
      );
    }

    let managerPayload: { name: string; email: string; password: string } | null =
      null;
    if (manager) {
      if (
        !manager.name ||
        !manager.email ||
        !manager.password ||
        String(manager.password).length < 8
      ) {
        throw new BadRequestError(
          "Nom, email et mot de passe d'au moins 8 caractères obligatoires pour le responsable",
        );
      }
      managerPayload = {
        name: String(manager.name).trim(),
        email: String(manager.email).trim().toLowerCase(),
        password: await bcrypt.hash(String(manager.password), 10),
      };
    }

    const newShop = await ShopService.createSecondaryShop(ownerId, userId, {
      ...shopData,
      manager: managerPayload,
    } as any);

    if (managerPayload) {
      const managerAccount = await prisma.user.findUnique({
        where: { email: managerPayload.email },
        select: { id: true },
      });
      if (managerAccount) {
        try {
          await AccountAuthService.requestEmailVerification(
            "USER",
            managerAccount.id,
          );
        } catch (emailError) {
          logger.error(
            "Boutique secondaire créée, mais email de vérification du responsable non envoyé",
            {
              userId: managerAccount.id,
              error:
                emailError instanceof Error
                  ? emailError.message
                  : "Erreur inconnue",
            },
          );
        }
      }
    }

    logger.info(`🏪 Boutique secondaire créée par User ${userId}`);
    return newShop;
  },

  getSettings: async (shopId: number) => {
    const shopData = await prisma.shop.findUnique({
      where: { id: shopId },
      include: {
        subscriptions: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
          include: { plan: true },
        },
        primaryShop: {
          include: {
            subscriptions: {
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: 1,
              include: { plan: true },
            },
          },
        },
        _count: {
          select: { users: true, products: true, sales: true, clients: true },
        },
      },
    });
    if (!shopData) {
      throw new NotFoundError("Boutique introuvable");
    }

    const effectiveSubscriptions = shopData.primaryShopId
      ? shopData.primaryShop?.subscriptions ?? []
      : shopData.subscriptions;
    const latestSub = effectiveSubscriptions[0] ?? null;
    let effectivePlanCode = "FREE";
    if (latestSub) {
      const gracePeriodDays =
        await SubscriptionLifecycleService.getGracePeriodDays();
      const lifecycle = SubscriptionLifecycleService.getLifecycleInfo(
        latestSub,
        gracePeriodDays,
      );
      const isEntitled =
        lifecycle.status === "ACTIVE" ||
        lifecycle.status === "TRIAL" ||
        lifecycle.status === "GRACE_PERIOD";
      effectivePlanCode = isEntitled ? (latestSub.plan?.code ?? "FREE") : "FREE";
    }

    return {
      ...shopData,
      subscriptions: effectiveSubscriptions,
      effectivePlanCode,
      subscriptionInherited: !!shopData.primaryShopId,
      billingShopId: shopData.primaryShopId ?? shopData.id,
      logoUrl: shopData.logoUrl
        ? getFullStorageUrl(LOGO_BUCKET, shopData.logoUrl)
        : null,
      invoiceStampUrl: shopData.invoiceStampUrl
        ? getFullStorageUrl(LOGO_BUCKET, shopData.invoiceStampUrl)
        : null,
    };
  },

  updateSettings: async (
    shopId: number,
    ownerId: number,
    payload: {
      name?: string;
      ownerName?: string;
      phone?: string;
      address?: string;
      ninea?: string;
      rccm?: string;
      businessType?: string;
      countryCode?: string;
      cashCloseEmailEnabled?: boolean;
    },
  ) => {
    const validated = validateShopSettings(payload);
    const nextBusinessType =
      payload.businessType !== undefined
        ? parseBusinessType(payload.businessType)
        : undefined;
    const nextCountryCode =
      payload.countryCode !== undefined
        ? normalizeCountryCode(payload.countryCode)
        : undefined;

    let nextCashCloseEmailEnabled: boolean | undefined;
    if (typeof payload.cashCloseEmailEnabled === "boolean") {
      if (payload.cashCloseEmailEnabled) {
        const currentSettings = await ShopService.getSettings(shopId);
        if (
          currentSettings.effectivePlanCode === "PRO" ||
          currentSettings.effectivePlanCode === "PREMIUM"
        ) {
          nextCashCloseEmailEnabled = true;
        }
      } else {
        nextCashCloseEmailEnabled = false;
      }
    }

    await prisma.$transaction(async (tx) => {
      const updated = await tx.shop.update({
        where: { id: shopId },
        data: {
          name: validated.name,
          ownerName: validated.ownerName,
          phone: validated.phone,
          address: validated.address,
          ...(validated.ninea !== undefined ? { ninea: validated.ninea } : {}),
          ...(validated.rccm !== undefined ? { rccm: validated.rccm } : {}),
          ...(nextBusinessType !== undefined
            ? { businessType: nextBusinessType }
            : {}),
          ...(nextCountryCode !== undefined
            ? { countryCode: nextCountryCode }
            : {}),
          ...(nextCashCloseEmailEnabled !== undefined
            ? { cashCloseEmailEnabled: nextCashCloseEmailEnabled }
            : {}),
        },
      });

      await tx.shopOwner.updateMany({
        where: { shopId, userId: ownerId },
        data: { phone: updated.phone },
      });
    });

    return ShopService.getSettings(shopId);
  },

  updateInvoiceSettings: async (
    shopId: number,
    payload: InvoiceSettingsInput,
  ) => {
    const settings = await ShopService.getSettings(shopId);
    assertCanCustomizeInvoice(settings.effectivePlanCode);

    const validated = validateInvoiceSettings(payload);
    if (Object.keys(validated).length === 0) {
      throw new BadRequestError("Aucun paramètre de facture fourni.");
    }

    await prisma.shop.update({
      where: { id: shopId },
      data: validated,
    });

    return ShopService.getSettings(shopId);
  },

  uploadInvoiceStamp: async (shopId: number, file?: Express.Multer.File) => {
    const settings = await ShopService.getSettings(shopId);
    assertCanUseInvoiceStamp(settings.effectivePlanCode);

    if (!file) {
      throw new BadRequestError("Aucun fichier reçu");
    }
    validateFile(file);

    const existing = await prisma.shop.findUnique({
      where: { id: shopId },
      select: { invoiceStampUrl: true },
    });

    const generatePath = `stamps/${cleanPath(file)}`;
    const uploaded = await UploadService.uploadFile(file, generatePath, "logo");

    await prisma.shop.update({
      where: { id: shopId },
      data: { invoiceStampUrl: uploaded.path },
    });

    if (existing?.invoiceStampUrl && existing.invoiceStampUrl !== uploaded.path) {
      await UploadService.deleteFiles(LOGO_BUCKET, [existing.invoiceStampUrl]);
    }

    return {
      invoiceStampUrl: getFullStorageUrl(LOGO_BUCKET, uploaded.path),
    };
  },

  deleteInvoiceStamp: async (shopId: number) => {
    const shop = await prisma.shop.findUnique({
      where: { id: shopId },
      select: { invoiceStampUrl: true },
    });
    if (!shop) {
      throw new NotFoundError("Boutique introuvable");
    }

    if (shop.invoiceStampUrl) {
      await UploadService.deleteFiles(LOGO_BUCKET, [shop.invoiceStampUrl]);
    }

    await prisma.shop.update({
      where: { id: shopId },
      data: { invoiceStampUrl: null },
    });
  },

  uploadLogo: async (shopId: number, file?: Express.Multer.File) => {
    if (!file) {
      throw new BadRequestError("Aucun fichier reçu");
    }
    validateFile(file);
    const generatePath = cleanPath(file);
    const logoPath = await UploadService.uploadFile(file, generatePath, "logo");

    const shop = await prisma.shop.update({
      where: { id: shopId },
      data: { logoUrl: logoPath.path },
    });

    return { generatePath, shop };
  },

  deleteLogo: async (shopId: number) => {
    const shop = await prisma.shop.findUnique({
      where: { id: shopId },
      select: { logoUrl: true },
    });
    if (!shop) {
      throw new NotFoundError("Boutique introuvable");
    }

    if (shop.logoUrl) {
      try {
        await UploadService.deleteFile(LOGO_BUCKET, shop.logoUrl);
      } catch (error) {
        logger.warn(
          `Suppression best-effort du logo échouée dans '${LOGO_BUCKET}' (chemin : ${shop.logoUrl})`,
          {
            shopId,
            error: error instanceof Error ? error.message : "Erreur inconnue",
          },
        );
      }
    }

    await prisma.shop.update({
      where: { id: shopId },
      data: { logoUrl: null },
    });
  },

  /**
   * Exporte l'intégralité des données d'une boutique (portabilité / droit d'accès).
   * Disponible sur toutes les formules (y compris Gratuit), mots de passe exclus.
   */
  exportShopData: async (shopId: number) => {
    const shop = await prisma.shop.findUnique({
      where: { id: shopId },
      select: {
        id: true,
        name: true,
        ownerName: true,
        email: true,
        phone: true,
        address: true,
        ninea: true,
        rccm: true,
        logoUrl: true,
        invoiceTemplate: true,
        invoicePrimaryColor: true,
        invoiceFooterText: true,
        invoiceShowLogo: true,
        invoiceShowNineaRccm: true,
        invoiceShowCashier: true,
        invoiceShowNotes: true,
        invoiceShowSignatureBox: true,
        invoiceStampUrl: true,
        status: true,
        currentShop: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!shop) {
      throw new NotFoundError("Boutique introuvable");
    }

    const [
      users,
      categories,
      products,
      clients,
      suppliers,
      sales,
      stockMovements,
      cashRegisters,
      subscriptions,
    ] = await Promise.all([
      prisma.user.findMany({
        where: { shopId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          emailVerifiedAt: true,
          termsAcceptedAt: true,
          termsVersion: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { id: "asc" },
      }),
      prisma.category.findMany({ where: { shopId }, orderBy: { id: "asc" } }),
      prisma.product.findMany({ where: { shopId }, orderBy: { id: "asc" } }),
      prisma.client.findMany({ where: { shopId }, orderBy: { id: "asc" } }),
      prisma.supplier.findMany({
        where: { shopId },
        include: {
          supplierDebts: {
            include: { payments: true },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { id: "asc" },
      }),
      prisma.sale.findMany({
        where: { shopId },
        include: {
          items: true,
          payments: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.stockMovement.findMany({
        where: { shopId },
        orderBy: { createdAt: "desc" },
      }),
      prisma.cashRegister.findMany({
        where: { shopId },
        include: { transactions: true },
        orderBy: { openedAt: "desc" },
      }),
      prisma.subscription.findMany({
        where: { shopId },
        include: {
          plan: { select: { code: true, name: true, price: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      formatVersion: "1.0",
      shop: {
        ...shop,
        logoUrl: shop.logoUrl
          ? getFullStorageUrl(LOGO_BUCKET, shop.logoUrl)
          : null,
        invoiceStampUrl: shop.invoiceStampUrl
          ? getFullStorageUrl(LOGO_BUCKET, shop.invoiceStampUrl)
          : null,
      },
      users,
      categories,
      products: products.map((p) => ({
        ...p,
        imageUrl: p.imageUrl
          ? getFullStorageUrl(PRODUCT_BUCKET, p.imageUrl)
          : null,
      })),
      clients,
      suppliers,
      sales,
      stockMovements,
      cashRegisters,
      subscriptions,
    };
  },

  /**
   * Programme la suppression de la boutique (délai de grâce de 30 jours,
   * accès immédiatement bloqué, purge automatique à J+30 ou via Super Admin).
   */
  deleteShopAccount: async (
    shopId: number,
    userId: number,
    payload: { password?: string; confirmation?: string; reason?: string },
  ) => {
    return ShopDeletionService.requestDeletion(shopId, userId, payload);
  },
};
