import { BadRequestError } from "../utils/errors.js";

const PHONE_ALLOWED_CHARS_RE = /^\+?[\d\s()-]+$/;
const NINEA_RE = /^[A-Za-z0-9\s-]{5,30}$/;
const RCCM_RE = /^[A-Za-z0-9\s./-]{5,50}$/;

export type ShopSettingsInput = {
  name?: unknown;
  ownerName?: unknown;
  phone?: unknown;
  address?: unknown;
  ninea?: unknown;
  rccm?: unknown;
};

export type ValidatedShopSettings = {
  name: string;
  ownerName: string;
  phone: string;
  address: string | null;
  ninea?: string | null;
  rccm?: string | null;
};

export function isValidInternationalPhone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || !PHONE_ALLOWED_CHARS_RE.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

export function validateShopSettings(
  payload: ShopSettingsInput,
): ValidatedShopSettings {
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (name.length < 2 || name.length > 100) {
    throw new BadRequestError(
      "Le nom de la boutique doit contenir entre 2 et 100 caractères.",
    );
  }

  const ownerName =
    typeof payload.ownerName === "string" ? payload.ownerName.trim() : "";
  if (ownerName.length < 2 || ownerName.length > 100) {
    throw new BadRequestError(
      "Le nom du propriétaire doit contenir entre 2 et 100 caractères.",
    );
  }

  const rawPhone =
    typeof payload.phone === "string"
      ? payload.phone.trim().replace(/\s+/g, " ")
      : "";
  if (!isValidInternationalPhone(rawPhone)) {
    throw new BadRequestError(
      "Numéro de téléphone invalide (format international attendu, ex : +221 77 123 45 67).",
    );
  }

  let address: string | null = null;
  if (payload.address !== undefined && payload.address !== null) {
    if (typeof payload.address !== "string") {
      throw new BadRequestError("L'adresse est invalide.");
    }
    const trimmed = payload.address.trim();
    if (trimmed.length > 200) {
      throw new BadRequestError(
        "L'adresse ne peut pas dépasser 200 caractères.",
      );
    }
    address = trimmed.length > 0 ? trimmed : null;
  }

  let ninea: string | null | undefined = undefined;
  if (payload.ninea !== undefined) {
    if (payload.ninea === null || payload.ninea === "") {
      ninea = null;
    } else if (typeof payload.ninea === "string") {
      const trimmed = payload.ninea.trim().replace(/\s+/g, " ");
      if (trimmed.length === 0) {
        ninea = null;
      } else if (!NINEA_RE.test(trimmed)) {
        throw new BadRequestError(
          "NINEA invalide (5 à 30 caractères : lettres, chiffres, espaces ou tirets).",
        );
      } else {
        ninea = trimmed.toUpperCase();
      }
    } else {
      throw new BadRequestError("Le NINEA est invalide.");
    }
  }

  let rccm: string | null | undefined = undefined;
  if (payload.rccm !== undefined) {
    if (payload.rccm === null || payload.rccm === "") {
      rccm = null;
    } else if (typeof payload.rccm === "string") {
      const trimmed = payload.rccm.trim().replace(/\s+/g, " ");
      if (trimmed.length === 0) {
        rccm = null;
      } else if (!RCCM_RE.test(trimmed)) {
        throw new BadRequestError(
          "RCCM invalide (5 à 50 caractères : lettres, chiffres, espaces, tirets, points ou /).",
        );
      } else {
        rccm = trimmed.toUpperCase();
      }
    } else {
      throw new BadRequestError("Le RCCM est invalide.");
    }
  }

  return {
    name,
    ownerName,
    phone: rawPhone,
    address,
    ...(ninea !== undefined ? { ninea } : {}),
    ...(rccm !== undefined ? { rccm } : {}),
  };
}
