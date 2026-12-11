import { randomUUID } from "node:crypto";
import { HELP_VIDEO_BUCKET } from "../../config/storage.config.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.js";
import { BadRequestError } from "../../utils/errors.js";
import { getFullStorageUrl } from "../../utils/file-upload.js";
import { UploadService } from "../uploads/upload.service.js";

export const VALID_HELP_MODULES = [
  "dashboard",
  "caisse",
  "produits",
  "clients",
  "fournisseurs",
  "stock",
  "ventes",
  "factures",
  "utilisateurs",
  "parametres",
] as const;

export type HelpModuleId = (typeof VALID_HELP_MODULES)[number];
export type HelpVideoLanguage = "fr" | "wo";

const ALLOWED_VIDEO_MIME_TYPES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
];

const MAX_VIDEO_SIZE = 40 * 1024 * 1024; // 40 Mo

export interface HelpVideoRecordDto {
  moduleId: string;
  fr: string | null;
  wo: string | null;
  duration: string | null;
  updatedAt: string | null;
}

function assertValidModuleId(moduleId: string): HelpModuleId {
  if (!VALID_HELP_MODULES.includes(moduleId as HelpModuleId)) {
    throw new BadRequestError(`Rubrique d'aide inconnue : ${moduleId}`);
  }
  return moduleId as HelpModuleId;
}

function assertValidLanguage(lang: string): HelpVideoLanguage {
  if (lang !== "fr" && lang !== "wo") {
    throw new BadRequestError(
      "Langue vidéo invalide. Utilisez 'fr' (Français) ou 'wo' (Wolof).",
    );
  }
  return lang;
}

function validateVideoFile(file: Express.Multer.File | undefined): Express.Multer.File {
  if (!file) {
    throw new BadRequestError("Aucun fichier vidéo n'a été fourni.");
  }
  if (!ALLOWED_VIDEO_MIME_TYPES.includes(file.mimetype)) {
    throw new BadRequestError(
      "Format vidéo non supporté. Utilisez un fichier MP4, WebM ou MOV.",
    );
  }
  if (file.size > MAX_VIDEO_SIZE) {
    throw new BadRequestError(
      "La vidéo dépasse la taille maximale autorisée (40 Mo).",
    );
  }
  return file;
}

function resolveVideoExtension(file: Express.Multer.File): string {
  if (file.mimetype === "video/webm") return "webm";
  if (file.mimetype === "video/quicktime") return "mov";
  return "mp4";
}

function serializeRecord(
  moduleId: string,
  row?: {
    frPath: string | null;
    woPath: string | null;
    duration: string | null;
    updatedAt: Date;
  } | null,
): HelpVideoRecordDto {
  return {
    moduleId,
    fr: getFullStorageUrl(HELP_VIDEO_BUCKET, row?.frPath ?? null),
    wo: getFullStorageUrl(HELP_VIDEO_BUCKET, row?.woPath ?? null),
    duration: row?.duration ?? null,
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
  };
}

export const HelpVideoService = {
  /**
   * Renvoie la map des vidéos publiées pour le Centre d'aide public.
   */
  listPublic: async (): Promise<Record<string, HelpVideoRecordDto>> => {
    const rows = await prisma.helpVideo.findMany();
    const map: Record<string, HelpVideoRecordDto> = {};
    for (const row of rows) {
      map[row.moduleId] = serializeRecord(row.moduleId, row);
    }
    return map;
  },

  /**
   * Renvoie les 10 rubriques d'aide avec leurs vidéos actuelles pour le Super Admin.
   */
  listAdmin: async (): Promise<HelpVideoRecordDto[]> => {
    const rows = await prisma.helpVideo.findMany();
    const byId = new Map(rows.map((r) => [r.moduleId, r]));
    return VALID_HELP_MODULES.map((moduleId) =>
      serializeRecord(moduleId, byId.get(moduleId) ?? null),
    );
  },

  /**
   * Upload (ou remplace) la vidéo FR ou Wolof d'une rubrique sur le stockage (R2 / Supabase).
   */
  uploadVideo: async (
    rawModuleId: string,
    rawLang: string,
    file: Express.Multer.File | undefined,
    rawDuration?: string,
  ): Promise<HelpVideoRecordDto> => {
    const moduleId = assertValidModuleId(rawModuleId);
    const lang = assertValidLanguage(rawLang);
    const validFile = validateVideoFile(file);

    const existing = await prisma.helpVideo.findUnique({
      where: { moduleId },
    });
    const oldPath = lang === "fr" ? existing?.frPath : existing?.woPath;

    const ext = resolveVideoExtension(validFile);
    const filePath = `${moduleId}/${lang}-${Date.now()}-${randomUUID()}.${ext}`;

    await UploadService.uploadFile(validFile, filePath, "help-video");

    const trimmedDuration =
      typeof rawDuration === "string" ? rawDuration.trim().slice(0, 32) : undefined;

    const pathUpdate = lang === "fr" ? { frPath: filePath } : { woPath: filePath };

    const updated = await prisma.helpVideo.upsert({
      where: { moduleId },
      create: {
        moduleId,
        ...pathUpdate,
        duration: trimmedDuration || null,
      },
      update: {
        ...pathUpdate,
        ...(trimmedDuration !== undefined ? { duration: trimmedDuration || null } : {}),
      },
    });

    // Suppression best-effort de l'ancienne vidéo pour éviter les fichiers orphelins
    if (oldPath && oldPath !== filePath) {
      try {
        await UploadService.deleteFile(HELP_VIDEO_BUCKET, oldPath);
      } catch (err) {
        logger.warn("Impossible de supprimer l'ancienne vidéo d'aide du stockage", {
          moduleId,
          lang,
          oldPath,
          err,
        });
      }
    }

    return serializeRecord(moduleId, updated);
  },

  /**
   * Met à jour la durée indicative d'une rubrique.
   */
  updateDuration: async (
    rawModuleId: string,
    rawDuration: string | null | undefined,
  ): Promise<HelpVideoRecordDto> => {
    const moduleId = assertValidModuleId(rawModuleId);
    const normalized =
      typeof rawDuration === "string" && rawDuration.trim().length > 0
        ? rawDuration.trim().slice(0, 32)
        : null;

    const updated = await prisma.helpVideo.upsert({
      where: { moduleId },
      create: {
        moduleId,
        duration: normalized,
      },
      update: {
        duration: normalized,
      },
    });

    return serializeRecord(moduleId, updated);
  },

  /**
   * Supprime la vidéo FR ou Wolof d'une rubrique (DB + stockage).
   */
  deleteVideo: async (
    rawModuleId: string,
    rawLang: string,
  ): Promise<HelpVideoRecordDto> => {
    const moduleId = assertValidModuleId(rawModuleId);
    const lang = assertValidLanguage(rawLang);

    const existing = await prisma.helpVideo.findUnique({
      where: { moduleId },
    });

    if (!existing) {
      return serializeRecord(moduleId, null);
    }

    const oldPath = lang === "fr" ? existing.frPath : existing.woPath;
    const updated = await prisma.helpVideo.update({
      where: { moduleId },
      data: lang === "fr" ? { frPath: null } : { woPath: null },
    });

    if (oldPath) {
      try {
        await UploadService.deleteFile(HELP_VIDEO_BUCKET, oldPath);
      } catch (err) {
        logger.warn("Impossible de supprimer la vidéo d'aide du stockage", {
          moduleId,
          lang,
          oldPath,
          err,
        });
      }
    }

    return serializeRecord(moduleId, updated);
  },
};
