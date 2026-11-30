import type { NextFunction, Request, Response } from "express";
import {
  clearShopAuthCookie,
  clearSuperAdminAuthCookie,
  setShopAuthCookie,
  setSuperAdminAuthCookie,
} from "../../helpers/auth-cookies.js";
import type { AuthRequest } from "../../middlewares/auth.middleware.js";
import { AuthService } from "./auth.service.js";

export const login = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const result = await AuthService.login(req.body?.email, req.body?.password);
    setShopAuthCookie(res, result.token);
    return res.status(200).json({ message: "Connexion réussie", ...result });
  } catch (error) {
    return next(error);
  }
};

export const logout = async (_req: Request, res: Response) => {
  clearShopAuthCookie(res);
  return res.status(200).json({ message: "Déconnexion réussie" });
};

export const loginSuperAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const result = await AuthService.loginSuperAdmin(
      req.body?.email,
      req.body?.password,
    );
    setSuperAdminAuthCookie(res, result.token);
    return res
      .status(200)
      .json({ message: "Connexion Super Admin réussie", ...result });
  } catch (error) {
    return next(error);
  }
};

export const logoutSuperAdmin = async (_req: Request, res: Response) => {
  clearSuperAdminAuthCookie(res);
  return res.status(200).json({ message: "Déconnexion Super Admin réussie" });
};

export const session = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const user = await AuthService.getSessionUser(
      req.user!.userId,
      req.user!.shopId,
    );
    return res.status(200).json({ user });
  } catch (error) {
    return next(error);
  }
};

export const me = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const data = await AuthService.getMe(req.user!.userId, req.user!.shopId);
    return res.status(200).json({ message: "ok", me: data });
  } catch (error) {
    return next(error);
  }
};

export const acceptTerms = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const data = await AuthService.acceptTerms(req.user!.userId);
    return res.status(200).json({
      message: "Conditions Générales d'Utilisation acceptées",
      ...data,
    });
  } catch (error) {
    return next(error);
  }
};
