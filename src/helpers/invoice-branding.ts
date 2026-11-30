import { BadRequestError, ForbiddenError } from "../utils/errors.js";

export const INVOICE_TEMPLATES = ["CLASSIC", "MODERN", "COMPACT", "ELEGANT"] as const;
export type InvoiceTemplate = (typeof INVOICE_TEMPLATES)[number];

export const DEFAULT_INVOICE_COLOR = "#0b7a5a";
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const PAID_CUSTOMIZATION_PLANS = ["BASIC", "PRO", "PREMIUM"] as const;
export const STAMP_PLANS = ["PRO", "PREMIUM"] as const;

export function canCustomizeInvoice(planCode?: string | null): boolean {
  return !!planCode && (PAID_CUSTOMIZATION_PLANS as readonly string[]).includes(planCode);
}

export function canUseInvoiceStamp(planCode?: string | null): boolean {
  return !!planCode && (STAMP_PLANS as readonly string[]).includes(planCode);
}

export function assertCanCustomizeInvoice(planCode?: string | null): void {
  if (!canCustomizeInvoice(planCode)) {
    throw new ForbiddenError(
      "La personnalisation des factures est disponible à partir du forfait Starter.",
      "PLAN_UPGRADE_REQUIRED",
    );
  }
}

export function assertCanUseInvoiceStamp(planCode?: string | null): void {
  if (!canUseInvoiceStamp(planCode)) {
    throw new ForbiddenError(
      "Le cachet / signature numérique sur facture est réservé aux forfaits Pro et Signature.",
      "PLAN_UPGRADE_REQUIRED",
    );
  }
}

export type InvoiceSettingsInput = {
  invoiceTemplate?: unknown;
  invoicePrimaryColor?: unknown;
  invoiceFooterText?: unknown;
  invoiceShowLogo?: unknown;
  invoiceShowNineaRccm?: unknown;
  invoiceShowCashier?: unknown;
  invoiceShowNotes?: unknown;
  invoiceShowSignatureBox?: unknown;
};

export type ValidatedInvoiceSettings = {
  invoiceTemplate?: InvoiceTemplate;
  invoicePrimaryColor?: string;
  invoiceFooterText?: string | null;
  invoiceShowLogo?: boolean;
  invoiceShowNineaRccm?: boolean;
  invoiceShowCashier?: boolean;
  invoiceShowNotes?: boolean;
  invoiceShowSignatureBox?: boolean;
};

export function validateInvoiceSettings(
  input: InvoiceSettingsInput,
): ValidatedInvoiceSettings {
  const out: ValidatedInvoiceSettings = {};

  if (input.invoiceTemplate !== undefined) {
    const raw = String(input.invoiceTemplate).trim().toUpperCase();
    if (!(INVOICE_TEMPLATES as readonly string[]).includes(raw)) {
      throw new BadRequestError(
        "Modèle de facture invalide (CLASSIC, MODERN, COMPACT ou ELEGANT attendu).",
      );
    }
    out.invoiceTemplate = raw as InvoiceTemplate;
  }

  if (input.invoicePrimaryColor !== undefined) {
    const color = String(input.invoicePrimaryColor).trim();
    if (!HEX_COLOR_RE.test(color)) {
      throw new BadRequestError(
        "Couleur principale invalide (format hexadécimal #RRGGBB attendu).",
      );
    }
    out.invoicePrimaryColor = color.toLowerCase();
  }

  if (input.invoiceFooterText !== undefined) {
    if (input.invoiceFooterText === null || input.invoiceFooterText === "") {
      out.invoiceFooterText = null;
    } else if (typeof input.invoiceFooterText === "string") {
      const trimmed = input.invoiceFooterText.trim();
      if (trimmed.length > 300) {
        throw new BadRequestError(
          "Le message de pied de facture ne peut pas dépasser 300 caractères.",
        );
      }
      out.invoiceFooterText = trimmed.length > 0 ? trimmed : null;
    } else {
      throw new BadRequestError("Le message de pied de facture est invalide.");
    }
  }

  const boolFields = [
    "invoiceShowLogo",
    "invoiceShowNineaRccm",
    "invoiceShowCashier",
    "invoiceShowNotes",
    "invoiceShowSignatureBox",
  ] as const;

  for (const field of boolFields) {
    if (input[field] !== undefined) {
      if (typeof input[field] !== "boolean") {
        throw new BadRequestError(`Option ${field} invalide (booléen attendu).`);
      }
      out[field] = input[field];
    }
  }

  return out;
}
