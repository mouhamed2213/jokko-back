import { Router } from "express";
import { videoUpload } from "../../config/storage.config.js";
import { protectSuperAdmin } from "../../middlewares/auth.middleware.js";
import { HelpVideoController } from "../help-videos/help-video.controller.js";
import { SuperAdminShopController } from "./controllers/super-admin.controller.js";
import { SuperAdminManagementController } from "./controllers/super-admin-management.controller.js";
import { SubscriptionOverviewController } from "./controllers/subscription-overview.controller.js";

const router = Router();

// Toutes les routes /api/super-admin/* sont réservées aux Super Admins.
router.use(protectSuperAdmin);

router.get("/me", SuperAdminShopController.me);

// Gestion des comptes Super Admin (toutes ces routes sont protégées par le middleware global).
router.get("/admins", SuperAdminManagementController.list);
router.post("/admins/invitations", SuperAdminManagementController.invite);
router.post("/admins/:id/invitation/resend", SuperAdminManagementController.resendInvitation);
router.patch("/admins/:id/status", SuperAdminManagementController.setActive);
router.get("/stats", SuperAdminShopController.getStats);
router.get("/analytics", SuperAdminShopController.getSaasAnalytics);
router.get("/subscriptions/overview", SubscriptionOverviewController.getStats);
router.get("/subscriptions", SubscriptionOverviewController.list);
router.get("/subscription-grace-period", SubscriptionOverviewController.getGracePeriod);
router.patch("/subscription-grace-period", SubscriptionOverviewController.updateGracePeriod);
router.get("/shops", SuperAdminShopController.listShops);
router.get("/shops/:id", SuperAdminShopController.getShopDetail);

// Propriétaires (lecture seule)
router.get("/owners", SuperAdminShopController.listOwners);
router.get("/owners/:id", SuperAdminShopController.getOwnerDetail);

// Archivage (suppression douce, réversible)
router.patch("/shops/:id/archive", SuperAdminShopController.archiveShop);
router.patch("/shops/:id/restore", SuperAdminShopController.restoreShop);

// Gestion des demandes de suppression (délai de grâce 30j + purge définitive)
router.patch(
  "/shops/:id/cancel-deletion",
  SuperAdminShopController.cancelShopDeletion,
);
router.delete(
  "/shops/:id/purge",
  SuperAdminShopController.purgeShopPermanently,
);

// Subscription management

router.post("/subscription", SuperAdminShopController.subscription);
router.patch("/subscription/payments/:paymentId/confirm", SuperAdminShopController.confirmSubscriptionPayment);
router.patch("/subscription/payments/:paymentId/cancel", SuperAdminShopController.cancelSubscriptionPayment);

router.patch(
  "/shops/:shopId/subscription/status",
  SuperAdminShopController.updateSubscriptionStatus,
);
router.patch(
  "/shops/:shopId/subscription/extend",
  SuperAdminShopController.extendTrialPeriod,
);

// Vidéos explicatives du Centre d'aide (FR / Wolof)
router.get("/help-videos", HelpVideoController.listAdmin);
router.post(
  "/help-videos/:moduleId/:lang",
  videoUpload.single("video"),
  HelpVideoController.uploadVideo,
);
router.patch("/help-videos/:moduleId", HelpVideoController.updateDuration);
router.delete("/help-videos/:moduleId/:lang", HelpVideoController.deleteVideo);

export default router;
