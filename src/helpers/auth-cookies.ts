import type { CookieOptions, Request, Response } from "express";
import { env } from "../config/env-config.js";

export const SHOP_AUTH_COOKIE = "jokko_token";
export const SUPER_ADMIN_AUTH_COOKIE = "jokko_sa_token";

const SHOP_COOKIE_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000; // 3 jours (identique au JWT login)
const SWITCH_SHOP_COOKIE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 1 jour (identique au JWT switchShop)
const SUPER_ADMIN_COOKIE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 1 jour (identique au JWT super-admin)

export function buildAuthCookieOptions(maxAgeMs?: number): CookieOptions {
  const isProd = env.mode === "production";
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    ...(typeof maxAgeMs === "number" ? { maxAge: maxAgeMs } : {}),
  };
}

export function setShopAuthCookie(
  res: Response,
  token: string,
  maxAgeMs = SHOP_COOKIE_MAX_AGE_MS,
) {
  res.cookie(SHOP_AUTH_COOKIE, token, buildAuthCookieOptions(maxAgeMs));
}

export function setSwitchShopAuthCookie(res: Response, token: string) {
  res.cookie(
    SHOP_AUTH_COOKIE,
    token,
    buildAuthCookieOptions(SWITCH_SHOP_COOKIE_MAX_AGE_MS),
  );
}

export function setSuperAdminAuthCookie(res: Response, token: string) {
  res.cookie(
    SUPER_ADMIN_AUTH_COOKIE,
    token,
    buildAuthCookieOptions(SUPER_ADMIN_COOKIE_MAX_AGE_MS),
  );
}

export function clearShopAuthCookie(res: Response) {
  res.clearCookie(SHOP_AUTH_COOKIE, buildAuthCookieOptions());
}

export function clearSuperAdminAuthCookie(res: Response) {
  res.clearCookie(SUPER_ADMIN_AUTH_COOKIE, buildAuthCookieOptions());
}

export function clearAllAuthCookies(res: Response) {
  clearShopAuthCookie(res);
  clearSuperAdminAuthCookie(res);
}

/**
 * Extrait la valeur d'un cookie nommé depuis l'en-tête HTTP Cookie (RFC 6265),
 * sans dépendance externe.
 */
export function getCookieValue(
  cookieHeader: string | undefined,
  name: string,
): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key !== name) continue;
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!rawValue) return undefined;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return undefined;
}

export function getShopCookieToken(req: Request): string | undefined {
  return getCookieValue(req.headers.cookie, SHOP_AUTH_COOKIE);
}

export function getSuperAdminCookieToken(req: Request): string | undefined {
  return getCookieValue(req.headers.cookie, SUPER_ADMIN_AUTH_COOKIE);
}
