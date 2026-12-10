import type { NextFunction, Response } from "express";
import type { AuthRequest } from "../../middlewares/auth.middleware.js";
import { ProformaService } from "./proforma.service.js";

export const getProformas = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const result = await ProformaService.list(
      req.user!.shopId,
      req.user!.ownerId,
      {
        search: String(req.query.search || ""),
        status: String(req.query.status || ""),
        page: Number(req.query.page) || 1,
        limit: Number(req.query.limit) || 10,
      },
    );
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
};

export const getProformaById = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const proforma = await ProformaService.getById(
      req.user!.shopId,
      req.user!.ownerId,
      Number(req.params.id),
    );
    return res.status(200).json(proforma);
  } catch (error) {
    return next(error);
  }
};

export const createProforma = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const proforma = await ProformaService.create(
      req.user!.shopId,
      req.user!.userId,
      req.user!.ownerId,
      req.body,
    );
    return res.status(201).json({
      message: "Facture proforma créée avec succès",
      proforma,
    });
  } catch (error) {
    return next(error);
  }
};

export const updateProforma = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const proforma = await ProformaService.update(
      req.user!.shopId,
      req.user!.ownerId,
      Number(req.params.id),
      req.body,
    );
    return res.status(200).json({
      message: "Facture proforma modifiée",
      proforma,
    });
  } catch (error) {
    return next(error);
  }
};

export const updateProformaStatus = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const proforma = await ProformaService.updateStatus(
      req.user!.shopId,
      req.user!.ownerId,
      Number(req.params.id),
      req.body?.status,
    );
    return res.status(200).json({
      message: "Statut de la proforma mis à jour",
      proforma,
    });
  } catch (error) {
    return next(error);
  }
};

export const convertProformaToSale = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const result = await ProformaService.convertToSale(
      req.user!.ownerId,
      req.user!.shopId,
      req.user!.userId,
      req.user!.role,
      Number(req.params.id),
      req.body || {},
    );
    return res.status(201).json({
      message: "Proforma convertie en vente avec succès",
      ...result,
    });
  } catch (error) {
    return next(error);
  }
};

export const deleteProforma = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    await ProformaService.remove(
      req.user!.shopId,
      req.user!.ownerId,
      Number(req.params.id),
    );
    return res.status(200).json({ message: "Facture proforma supprimée" });
  } catch (error) {
    return next(error);
  }
};
