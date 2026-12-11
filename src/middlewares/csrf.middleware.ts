import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env-config.js";
import { logger } from "../config/logger.js";
import {
  getShopCookieToken,
  getSuperAdminCookieToken,
} from "../helpers/auth-cookies.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const PROD_ALLOWED_ORIGINS = new Set([
  "https://jokko-business.com",
  "https://www.jokko-business.com",
]);

const DEV_ALLOWED_ORIGINS = new Set([
  ...PROD_ALLOWED_ORIGINS,
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4200",
  "http://127.0.0.1:4200",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

function extractOriginFromReferer(referer: string | undefined): string | null {
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

export function isTrustedCsrfOrigin(
  origin: string | null,
  mode: string = env.mode,
): boolean {
  if (!origin) return false;
  if (mode === "production") {
    return PROD_ALLOWED_ORIGINS.has(origin);
  }
  if (DEV_ALLOWED_ORIGINS.has(origin)) return true;
  // En dev local, autoriser aussi les IP LAN Vite (ex. http://192.168.x.x:5173)
  try {
    const parsed = new URL(origin);
    return parsed.port === "5173" && parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Protection CSRF (défense en profondeur en complément de SameSite=Lax + CORS).
 *
 * Sur toute requête mutante (POST, PUT, PATCH, DELETE) authentifiée par cookie
 * HttpOnly (jokko_token ou jokko_sa_token), vérifie :
 * 1. La présence de l'en-tête personnalisé X-Requested-With: XMLHttpRequest
 *    (impossible à envoyer par un formulaire HTML ou une requête cross-site sans CORS).
 * 2. Que l'en-tête Origin (ou à défaut Referer) correspond strictement à une
 *    origine autorisée (bloque aussi les attaques depuis un autre sous-domaine).
 */
export function createCsrfProtection(mode: string = env.mode) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      return next();
    }

    const hasAuthCookie = Boolean(
      getShopCookieToken(req) || getSuperAdminCookieToken(req),
    );
    if (!hasAuthCookie) {
      return next();
    }

    const requestedWith = req.get("x-requested-with")?.trim().toLowerCase();
    if (requestedWith !== "xmlhttprequest") {
      logger.warn("Requête bloquée par protection CSRF (X-Requested-With manquant)", {
        method: req.method,
        url: req.originalUrl,
        origin: req.get("origin") ?? null,
      });
      return res.status(403).json({
        code: "CSRF_FORBIDDEN",
        message: "Requête bloquée par la protection CSRF.",
      });
    }

    const rawOrigin = req.get("origin")?.trim() || null;
    const effectiveOrigin =
      rawOrigin || extractOriginFromReferer(req.get("referer"));

    if (!isTrustedCsrfOrigin(effectiveOrigin, mode)) {
      logger.warn("Requête bloquée par protection CSRF (origine non autorisée)", {
        method: req.method,
        url: req.originalUrl,
        origin: effectiveOrigin,
      });
      return res.status(403).json({
        code: "CSRF_FORBIDDEN",
        message: "Origine de requête non autorisée.",
      });
    }

    return next();
  };
}

export const csrfProtection = createCsrfProtection();
