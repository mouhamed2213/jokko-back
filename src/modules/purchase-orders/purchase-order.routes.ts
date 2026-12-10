import { Router } from "express";
import { authorizeRoles, protect } from "../../middlewares/auth.middleware.js";
import { validateNumericParams } from "../../middlewares/validate.middleware.js";
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  getLowStockSuggestions,
  getPurchaseOrderById,
  getPurchaseOrders,
  markPurchaseOrderOrdered,
  receivePurchaseOrder,
} from "./purchase-order.controller.js";

const router = Router();

router.get(
  "/suggestions",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  getLowStockSuggestions,
);
router.get("/", protect, authorizeRoles("ADMIN", "EMPLOYEE"), getPurchaseOrders);
router.get(
  "/:id",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  validateNumericParams("id"),
  getPurchaseOrderById,
);
router.post(
  "/",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  createPurchaseOrder,
);
router.patch(
  "/:id/order",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  validateNumericParams("id"),
  markPurchaseOrderOrdered,
);
router.post(
  "/:id/receive",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  validateNumericParams("id"),
  receivePurchaseOrder,
);
router.patch(
  "/:id/cancel",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  validateNumericParams("id"),
  cancelPurchaseOrder,
);

export default router;
