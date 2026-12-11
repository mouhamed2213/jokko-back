import { Router } from "express";
import analyticsRoutes from "../modules/analytics/analytics.routes.js";
import authRoutes from "../modules/auth/auth.routes.js";
import cashRoutes from "../modules/cash/cash.routes.js";
import categoryRoutes from "../modules/categories/category.routes.js";
import clientRoutes from "../modules/clients/client.routes.js";
import contactRoutes from "../modules/contact/contact.routes.js";
import dashboardRoutes from "../modules/dashboard/dashboard.routes.js";
import helpVideoRoutes from "../modules/help-videos/help-video.routes.js";
import invoiceRoutes from "../modules/invoices/invoice.routes.js";
import { maintenanceMiddleware } from "../modules/maintenance/maintenance.middleware.js";
import maintenanceRoutes from "../modules/maintenance/maintenance.routes.js";
import notificationRoutes from "../modules/notifications/notification.routes.js";
import productRoutes from "../modules/products/product.routes.js";
import proformaRoutes from "../modules/proformas/proforma.routes.js";
import purchaseOrderRoutes from "../modules/purchase-orders/purchase-order.routes.js";
import saleRoutes from "../modules/sales/sale.routes.js";
import shopRoutes from "../modules/shops/shop.routes.js";
import stockRoutes from "../modules/stock/stock.routes.js";
import subscriptionRoutes from "../modules/subscriptions/subscription.routes.js";
import superAdminRoutes from "../modules/super-admin/super-admin.routes.js";
import supplierRoutes from "../modules/suppliers/supplier.routes.js";
import userRoutes from "../modules/users/user.routes.js";

/**
 * Routeur principal de l'API v1 (/api/v1).
 * L'ordre des middlewares est important : auth, super-admin et maintenance
 * restent accessibles même lorsque le mode maintenance est activé.
 */
export function createV1Router(): Router {
  const router = Router();

  router.use("/auth", authRoutes);
  router.use("/super-admin", superAdminRoutes);
  router.use("/maintenance", maintenanceRoutes);
  router.use("/help-videos", helpVideoRoutes);

  router.use(maintenanceMiddleware);
  router.use("/contact", contactRoutes);
  router.use("/users", userRoutes);
  router.use("/categories", categoryRoutes);
  router.use("/products", productRoutes);
  router.use("/clients", clientRoutes);
  router.use("/suppliers", supplierRoutes);
  router.use("/stock", stockRoutes);
  router.use("/sales", saleRoutes);
  router.use("/invoices", invoiceRoutes);
  router.use("/proformas", proformaRoutes);
  router.use("/purchase-orders", purchaseOrderRoutes);
  router.use("/cash", cashRoutes);
  router.use("/dashboard", dashboardRoutes);
  router.use("/shop", shopRoutes);
  router.use("/notifications", notificationRoutes);
  router.use("/subscription", subscriptionRoutes);
  router.use("/analytics", analyticsRoutes);

  return router;
}
