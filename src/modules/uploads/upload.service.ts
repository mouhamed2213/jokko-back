import {
  HELP_VIDEO_BUCKET,
  LOGO_BUCKET,
  PRODUCT_BUCKET,
} from "../../config/storage.config.js";
import { AppError } from "../../utils/errors.js";
import { getStorageProvider } from "./storage-provider.js";

function resolveBucket(imageFor: string): string {
  if (imageFor === "logo") return LOGO_BUCKET;
  if (imageFor === "product") return PRODUCT_BUCKET;
  if (imageFor === "help-video") return HELP_VIDEO_BUCKET;
  throw new AppError(`Type d'upload inconnu : ${imageFor}`, 400);
}

export const UploadService = {
  uploadFile: async (
    file: Express.Multer.File,
    filePath: string,
    imageFor: string,
  ) => {
    const bucket = resolveBucket(imageFor);
    return getStorageProvider().upload(
      bucket,
      filePath,
      file.buffer,
      file.mimetype,
    );
  },

  deleteFile: async (bucket: string, path: string) => {
    await getStorageProvider().delete(bucket, path);
    return [path];
  },

  // Suppression par lot (best-effort, utilisé lors de la suppression d'une boutique)
  deleteFiles: async (bucket: string, paths: string[]) => {
    const validPaths = paths
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (validPaths.length === 0) return [];

    await getStorageProvider().deleteMany(bucket, validPaths);
    return validPaths;
  },
};
