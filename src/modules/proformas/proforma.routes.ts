import { Router } from "express";
import { authorizeRoles, protect } from "../../middlewares/auth.middleware.js";
import { validateNumericParams } from "../../middlewares/validate.middleware.js";
import {
  convertProformaToSale,
  createProforma,
  deleteProforma,
  getProformaById,
  getProformas,
  updateProforma,
  updateProformaStatus,
} from "./proforma.controller.js";

const router = Router();

router.get("/", protect, authorizeRoles("ADMIN", "EMPLOYEE"), getProformas);
router.get(
  "/:id",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  validateNumericParams("id"),
  getProformaById,
);
router.post("/", protect, authorizeRoles("ADMIN", "EMPLOYEE"), createProforma);
router.put(
  "/:id",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  validateNumericParams("id"),
  updateProforma,
);
router.patch(
  "/:id/status",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  validateNumericParams("id"),
  updateProformaStatus,
);
router.post(
  "/:id/convert",
  protect,
  authorizeRoles("ADMIN", "EMPLOYEE"),
  validateNumericParams("id"),
  convertProformaToSale,
);
router.delete(
  "/:id",
  protect,
  authorizeRoles("ADMIN"),
  validateNumericParams("id"),
  deleteProforma,
);

export default router;
