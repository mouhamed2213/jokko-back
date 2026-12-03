import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { env } from "../../config/env-config.js";
import { logger } from "../../config/logger.js";
import { getSupabaseClient } from "../../config/storage.config.js";
import { AppError } from "../../utils/errors.js";

export interface StorageProvider {
  readonly name: "supabase" | "r2";
  upload(
    bucket: string,
    path: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<{ path: string }>;
  delete(bucket: string, path: string): Promise<void>;
  deleteMany(bucket: string, paths: string[]): Promise<void>;
}

export interface R2Config {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

/**
 * Construit la clé S3/R2 standardisée : "<bucket>/<relativePath>"
 * (ex: "logos/1765-uuid.png", "products/1765-uuid.webp").
 */
export function buildR2ObjectKey(bucket: string, relativePath: string): string {
  const cleanBucket = bucket.replace(/^\/+|\/+$/g, "");
  const cleanFile = relativePath.replace(/^\/+/, "");
  return cleanBucket ? `${cleanBucket}/${cleanFile}` : cleanFile;
}

export function resolvePublicStorageUrl(
  bucket: string,
  relativePath: string | null,
  publicBaseUrl: string,
): string | null {
  if (!relativePath) return null;
  if (
    relativePath.startsWith("http://") ||
    relativePath.startsWith("https://")
  ) {
    return relativePath;
  }
  const base = publicBaseUrl.replace(/\/+$/, "");
  const key = buildR2ObjectKey(bucket, relativePath);
  return `${base}/${key}`;
}

export function createR2StorageProvider(config: R2Config): StorageProvider {
  if (
    !config.endpoint ||
    !config.accessKeyId ||
    !config.secretAccessKey ||
    !config.bucket
  ) {
    throw new Error(
      "Configuration Cloudflare R2 incomplète : R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY et R2_BUCKET sont requis.",
    );
  }

  const client = new S3Client({
    region: "auto",
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  return {
    name: "r2",

    async upload(bucket, path, buffer, contentType) {
      const key = buildR2ObjectKey(bucket, path);
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: config.bucket,
            Key: key,
            Body: buffer,
            ContentType: contentType,
            CacheControl: "public, max-age=31536000, immutable",
          }),
        );
        return { path };
      } catch (error) {
        logger.warn("Cloudflare R2 Upload Error:", error);
        throw new AppError("Échec de l'upload du fichier");
      }
    },

    async delete(bucket, path) {
      const key = buildR2ObjectKey(bucket, path);
      try {
        await client.send(
          new DeleteObjectCommand({
            Bucket: config.bucket,
            Key: key,
          }),
        );
      } catch (error) {
        logger.warn("Cloudflare R2 Delete Error:", error);
        throw new AppError("Impossible de supprimer l'image");
      }
    },

    async deleteMany(bucket, paths) {
      const keys = paths
        .map((p) => p.trim())
        .filter((p) => p.length > 0)
        .map((p) => ({ Key: buildR2ObjectKey(bucket, p) }));
      if (keys.length === 0) return;

      try {
        await client.send(
          new DeleteObjectsCommand({
            Bucket: config.bucket,
            Delete: { Objects: keys, Quiet: true },
          }),
        );
      } catch (error) {
        logger.warn(
          `Cloudflare R2 Bulk Delete Error (bucket=${bucket}, count=${keys.length}):`,
          error,
        );
      }
    },
  };
}

export function createSupabaseStorageProvider(): StorageProvider {
  return {
    name: "supabase",

    async upload(bucket, path, buffer, contentType) {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase.storage
        .from(bucket)
        .upload(path, buffer, {
          contentType,
          upsert: true,
        });
      if (error) {
        logger.warn("Supabase Storage Upload Error:", error);
        throw new AppError("Échec de l'upload du fichier");
      }
      return { path: data?.path ?? path };
    },

    async delete(bucket, path) {
      const supabase = getSupabaseClient();
      const { error } = await supabase.storage.from(bucket).remove([path]);
      if (error) {
        logger.warn("Supabase Storage Delete Error:", error);
        throw new AppError("Impossible de supprimer l'image");
      }
    },

    async deleteMany(bucket, paths) {
      const validPaths = paths.map((p) => p.trim()).filter((p) => p.length > 0);
      if (validPaths.length === 0) return;

      const supabase = getSupabaseClient();
      const { error } = await supabase.storage.from(bucket).remove(validPaths);
      if (error) {
        logger.warn(
          `Supabase Storage Bulk Delete Error (bucket=${bucket}, count=${validPaths.length}):`,
          error,
        );
      }
    },
  };
}

let cachedProvider: StorageProvider | null = null;

export function getStorageProvider(): StorageProvider {
  if (cachedProvider) return cachedProvider;

  if (env.storage.provider === "r2") {
    cachedProvider = createR2StorageProvider(env.storage.r2);
    logger.info(
      `📦 Stockage fichiers initialisé : Cloudflare R2 (bucket=${env.storage.r2.bucket})`,
    );
  } else {
    cachedProvider = createSupabaseStorageProvider();
    logger.info("📦 Stockage fichiers initialisé : Supabase Storage");
  }

  return cachedProvider;
}
