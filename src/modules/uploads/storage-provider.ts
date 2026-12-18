import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { env } from "../../config/env-config.js";
import { logger } from "../../config/logger.js";
import { getSupabaseClient } from "../../config/storage.config.js";
import {
  storageCircuitBreaker,
  withTimeout,
} from "../../helpers/external-resilience.js";
import { ServiceUnavailableError } from "../../utils/errors.js";

const IMAGE_UPLOAD_TIMEOUT_MS = 20_000;
const VIDEO_UPLOAD_TIMEOUT_MS = 90_000;
const STORAGE_DELETE_TIMEOUT_MS = 8_000;

const uploadTimeoutFor = (contentType: string): number =>
  contentType.startsWith("video/")
    ? VIDEO_UPLOAD_TIMEOUT_MS
    : IMAGE_UPLOAD_TIMEOUT_MS;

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
        await storageCircuitBreaker.execute(() =>
          withTimeout(
            () =>
              client.send(
                new PutObjectCommand({
                  Bucket: config.bucket,
                  Key: key,
                  Body: buffer,
                  ContentType: contentType,
                  CacheControl: "public, max-age=31536000, immutable",
                }),
              ),
            uploadTimeoutFor(contentType),
            "stockage R2",
          ),
        );
        return { path };
      } catch (error) {
        logger.warn("Cloudflare R2 Upload Error:", error);
        if (error instanceof ServiceUnavailableError) {
          throw error;
        }
        throw new ServiceUnavailableError(
          "Le service de stockage de fichiers est temporairement indisponible. Vous pouvez continuer sans fichier et réessayer plus tard.",
          "STORAGE_UPLOAD_FAILED",
        );
      }
    },

    async delete(bucket, path) {
      const key = buildR2ObjectKey(bucket, path);
      try {
        await storageCircuitBreaker.execute(() =>
          withTimeout(
            () =>
              client.send(
                new DeleteObjectCommand({
                  Bucket: config.bucket,
                  Key: key,
                }),
              ),
            STORAGE_DELETE_TIMEOUT_MS,
            "stockage R2",
          ),
        );
      } catch (error) {
        logger.warn("Cloudflare R2 Delete Error:", error);
        if (error instanceof ServiceUnavailableError) {
          throw error;
        }
        throw new ServiceUnavailableError(
          "Impossible de supprimer le fichier distant pour le moment.",
          "STORAGE_DELETE_FAILED",
        );
      }
    },

    async deleteMany(bucket, paths) {
      const keys = paths
        .map((p) => p.trim())
        .filter((p) => p.length > 0)
        .map((p) => ({ Key: buildR2ObjectKey(bucket, p) }));
      if (keys.length === 0) return;

      try {
        await storageCircuitBreaker.execute(() =>
          withTimeout(
            () =>
              client.send(
                new DeleteObjectsCommand({
                  Bucket: config.bucket,
                  Delete: { Objects: keys, Quiet: true },
                }),
              ),
            STORAGE_DELETE_TIMEOUT_MS,
            "stockage R2",
          ),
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
      try {
        const result = await storageCircuitBreaker.execute(() =>
          withTimeout(
            async () => {
              const { data, error } = await supabase.storage
                .from(bucket)
                .upload(path, buffer, {
                  contentType,
                  upsert: true,
                });
              if (error) {
                throw error;
              }
              return { path: data?.path ?? path };
            },
            uploadTimeoutFor(contentType),
            "stockage Supabase",
          ),
        );
        return result;
      } catch (error) {
        logger.warn("Supabase Storage Upload Error:", error);
        if (error instanceof ServiceUnavailableError) {
          throw error;
        }
        throw new ServiceUnavailableError(
          "Le service de stockage de fichiers est temporairement indisponible. Vous pouvez continuer sans fichier et réessayer plus tard.",
          "STORAGE_UPLOAD_FAILED",
        );
      }
    },

    async delete(bucket, path) {
      const supabase = getSupabaseClient();
      try {
        await storageCircuitBreaker.execute(() =>
          withTimeout(
            async () => {
              const { error } = await supabase.storage
                .from(bucket)
                .remove([path]);
              if (error) {
                throw error;
              }
            },
            STORAGE_DELETE_TIMEOUT_MS,
            "stockage Supabase",
          ),
        );
      } catch (error) {
        logger.warn("Supabase Storage Delete Error:", error);
        if (error instanceof ServiceUnavailableError) {
          throw error;
        }
        throw new ServiceUnavailableError(
          "Impossible de supprimer le fichier distant pour le moment.",
          "STORAGE_DELETE_FAILED",
        );
      }
    },

    async deleteMany(bucket, paths) {
      const validPaths = paths.map((p) => p.trim()).filter((p) => p.length > 0);
      if (validPaths.length === 0) return;

      const supabase = getSupabaseClient();
      try {
        await storageCircuitBreaker.execute(() =>
          withTimeout(
            async () => {
              const { error } = await supabase.storage
                .from(bucket)
                .remove(validPaths);
              if (error) {
                throw error;
              }
            },
            STORAGE_DELETE_TIMEOUT_MS,
            "stockage Supabase",
          ),
        );
      } catch (error) {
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
