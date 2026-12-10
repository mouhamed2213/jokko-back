import type { NextFunction, Response } from "express";
import type { AuthRequest } from "../../middlewares/auth.middleware.js";
import { PurchaseOrderService } from "./purchase-order.service.js";

export const getLowStockSuggestions = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const result = await PurchaseOrderService.getLowStockSuggestions(
      req.user!.shopId,
    );
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
};

export const getPurchaseOrders = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { status, supplierId, q } = req.query;
    const orders = await PurchaseOrderService.list(
      req.user!.shopId,
      req.user!.userId,
      {
        status: status ? String(status) : undefined,
        supplierId: supplierId ? Number(supplierId) : undefined,
        q: q ? String(q) : undefined,
      },
    );
    return res.status(200).json(orders);
  } catch (error) {
    return next(error);
  }
};

export const getPurchaseOrderById = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const order = await PurchaseOrderService.getById(
      req.user!.shopId,
      req.user!.userId,
      Number(req.params.id),
    );
    return res.status(200).json(order);
  } catch (error) {
    return next(error);
  }
};

export const createPurchaseOrder = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const order = await PurchaseOrderService.create(
      req.user!.shopId,
      req.user!.userId,
      req.body,
    );
    return res.status(201).json(order);
  } catch (error) {
    return next(error);
  }
};

export const markPurchaseOrderOrdered = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const order = await PurchaseOrderService.markOrdered(
      req.user!.shopId,
      req.user!.userId,
      Number(req.params.id),
    );
    return res.status(200).json(order);
  } catch (error) {
    return next(error);
  }
};

export const receivePurchaseOrder = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const order = await PurchaseOrderService.receive(
      req.user!.shopId,
      req.user!.userId,
      Number(req.params.id),
      req.body,
    );
    return res.status(200).json(order);
  } catch (error) {
    return next(error);
  }
};

export const cancelPurchaseOrder = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const order = await PurchaseOrderService.cancel(
      req.user!.shopId,
      req.user!.userId,
      Number(req.params.id),
    );
    return res.status(200).json(order);
  } catch (error) {
    return next(error);
  }
};
