import { Router } from "express";
import { upload } from "../../config/storage.config.js";
import { authorizeRoles, protect } from "../../middlewares/auth.middleware.js";
import {
  createSecondShop,
  createShop,
  deleteInvoiceStamp,
  deleteShopAccount,
  deleteShopLogo,
  exportShopData,
  getShops,
  getShopSettings,
  switchShop,
  updateInvoiceSettings,
  updateShopSettings,
  uploadInvoiceStamp,
  uploadShopLogo,
} from "./shop.controller.js";

const router = Router();

router.post("/", createShop);
router.post(
  "/create-second-shop",
  protect,
  authorizeRoles("ADMIN"),
  createSecondShop,
);
router.get("/", protect, authorizeRoles("ADMIN", "EMPLOYEE"), getShops);
router.post("/switch", protect, authorizeRoles("ADMIN"), switchShop);
router.get(
  "/settings",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  getShopSettings,
);
router.put("/settings", protect, authorizeRoles("ADMIN"), updateShopSettings);
router.post(
  "/logo",
  protect,
  authorizeRoles("ADMIN"),
  upload.single("logo"),
  uploadShopLogo,
);
router.delete("/logo", protect, authorizeRoles("ADMIN"), deleteShopLogo);
router.put(
  "/invoice-settings",
  protect,
  authorizeRoles("ADMIN"),
  updateInvoiceSettings,
);
router.post(
  "/invoice-stamp",
  protect,
  authorizeRoles("ADMIN"),
  upload.single("stamp"),
  uploadInvoiceStamp,
);
router.delete(
  "/invoice-stamp",
  protect,
  authorizeRoles("ADMIN"),
  deleteInvoiceStamp,
);
router.get("/export", protect, authorizeRoles("ADMIN"), exportShopData);
router.post(
  "/delete-account",
  protect,
  authorizeRoles("ADMIN"),
  deleteShopAccount,
);

export default router;
