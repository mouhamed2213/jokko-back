import { ShopBusinessType } from "../database/prisma/generated/prisma/enums.js";
import { BadRequestError } from "../utils/errors.js";

export type BusinessTypeMeta = {
  code: ShopBusinessType;
  label: string;
  defaultInvoiceTemplate: "CLASSIC" | "MODERN" | "COMPACT" | "ELEGANT";
  defaultCategories: string[];
};

export const BUSINESS_TYPE_CONFIG: Record<ShopBusinessType, BusinessTypeMeta> = {
  GENERAL_STORE: {
    code: ShopBusinessType.GENERAL_STORE,
    label: "Boutique / Commerce général",
    defaultInvoiceTemplate: "CLASSIC",
    defaultCategories: ["Alimentation", "Boissons", "Hygiène", "Divers"],
  },
  SUPERMARKET: {
    code: ShopBusinessType.SUPERMARKET,
    label: "Supérette / Alimentation",
    defaultInvoiceTemplate: "CLASSIC",
    defaultCategories: [
      "Alimentation",
      "Boissons",
      "Produits laitiers",
      "Hygiène & Entretien",
      "Confiserie",
    ],
  },
  HARDWARE: {
    code: ShopBusinessType.HARDWARE,
    label: "Quincaillerie / Matériaux",
    defaultInvoiceTemplate: "COMPACT",
    defaultCategories: [
      "Outillage",
      "Plomberie",
      "Électricité",
      "Peinture",
      "Ciment & Matériaux",
    ],
  },
  PHARMACY: {
    code: ShopBusinessType.PHARMACY,
    label: "Pharmacie / Parapharmacie",
    defaultInvoiceTemplate: "CLASSIC",
    defaultCategories: [
      "Médicaments",
      "Parapharmacie",
      "Hygiène bébé",
      "Compléments",
    ],
  },
  COSMETICS: {
    code: ShopBusinessType.COSMETICS,
    label: "Cosmétiques / Parfumerie",
    defaultInvoiceTemplate: "ELEGANT",
    defaultCategories: [
      "Soins visage & corps",
      "Parfums",
      "Cheveux",
      "Maquillage",
    ],
  },
  FASHION: {
    code: ShopBusinessType.FASHION,
    label: "Mode / Habillement & Chaussures",
    defaultInvoiceTemplate: "ELEGANT",
    defaultCategories: [
      "Hommes",
      "Femmes",
      "Enfants",
      "Chaussures",
      "Accessoires",
    ],
  },
  ELECTRONICS: {
    code: ShopBusinessType.ELECTRONICS,
    label: "Électronique / Téléphonie",
    defaultInvoiceTemplate: "MODERN",
    defaultCategories: [
      "Téléphones",
      "Accessoires",
      "Informatique",
      "Audio",
    ],
  },
  RESTAURANT: {
    code: ShopBusinessType.RESTAURANT,
    label: "Restaurant / Fast-food / Café",
    defaultInvoiceTemplate: "CLASSIC",
    defaultCategories: ["Plats", "Boissons", "Desserts", "À emporter"],
  },
  WHOLESALE: {
    code: ShopBusinessType.WHOLESALE,
    label: "Gros / Demi-gros / Dépôt",
    defaultInvoiceTemplate: "COMPACT",
    defaultCategories: [
      "Sacs & Cartons",
      "Alimentation gros",
      "Boissons gros",
      "Divers",
    ],
  },
  OTHER: {
    code: ShopBusinessType.OTHER,
    label: "Autre activité",
    defaultInvoiceTemplate: "CLASSIC",
    defaultCategories: ["Produits", "Services", "Divers"],
  },
};

const VALID_BUSINESS_TYPES = new Set<string>(Object.values(ShopBusinessType));

export function parseBusinessType(
  raw: unknown,
  fallback: ShopBusinessType = ShopBusinessType.GENERAL_STORE,
): ShopBusinessType {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return fallback;
  }
  const normalized = String(raw).trim().toUpperCase();
  if (!VALID_BUSINESS_TYPES.has(normalized)) {
    throw new BadRequestError("Type de boutique invalide.");
  }
  return normalized as ShopBusinessType;
}

export function getBusinessTypeMeta(code?: ShopBusinessType | null): BusinessTypeMeta {
  if (!code || !BUSINESS_TYPE_CONFIG[code]) {
    return BUSINESS_TYPE_CONFIG.GENERAL_STORE;
  }
  return BUSINESS_TYPE_CONFIG[code];
}
