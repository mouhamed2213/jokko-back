import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createClient } from "@supabase/supabase-js";
import { env } from "../config/env-config.js";
import { prisma } from "../config/prisma.js";
import { LOGO_BUCKET, PRODUCT_BUCKET } from "../config/storage.config.js";
import { buildR2ObjectKey } from "../modules/uploads/storage-provider.js";

const DRY_RUN = process.argv.includes("--dry-run");

function guessContentType(path: string, fallback?: string | null): string {
  if (fallback && fallback !== "application/octet-stream") return fallback;
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "svg") return "image/svg+xml";
  if (ext === "pdf") return "application/pdf";
  return "image/png";
}

async function existsInR2(
  s3: S3Client,
  bucket: string,
  key: string,
): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (!env.storage.superbaseUrl || !env.storage.superbaseSecretKey) {
    throw new Error(
      "SUPABASE_URL et SUPABASE_SECRET_KEY sont requis pour lire les fichiers source.",
    );
  }
  const { endpoint, accessKeyId, secretAccessKey, bucket } = env.storage.r2;
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error(
      "R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY et R2_BUCKET sont requis.",
    );
  }

  const supabase = createClient(
    env.storage.superbaseUrl,
    env.storage.superbaseSecretKey,
  );
  const s3 = new S3Client({
    region: "auto",
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
  });

  const [shops, products] = await Promise.all([
    prisma.shop.findMany({
      select: { id: true, logoUrl: true, invoiceStampUrl: true },
    }),
    prisma.product.findMany({
      where: { imageUrl: { not: null } },
      select: { id: true, imageUrl: true },
    }),
  ]);

  const targets: Array<{ bucket: string; path: string }> = [];
  const seen = new Set<string>();
  const addTarget = (srcBucket: string, rawPath?: string | null) => {
    if (!rawPath) return;
    const trimmed = rawPath.trim();
    if (!trimmed || trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      return;
    }
    const key = buildR2ObjectKey(srcBucket, trimmed);
    if (seen.has(key)) return;
    seen.add(key);
    targets.push({ bucket: srcBucket, path: trimmed });
  };

  for (const shop of shops) {
    addTarget(LOGO_BUCKET, shop.logoUrl);
    addTarget(LOGO_BUCKET, shop.invoiceStampUrl);
  }
  for (const product of products) {
    addTarget(PRODUCT_BUCKET, product.imageUrl);
  }

  console.log(
    `📦 Migration Supabase Storage → Cloudflare R2 (${bucket}) ${DRY_RUN ? "[DRY-RUN]" : ""}`,
  );
  console.log(`🔎 ${targets.length} fichier(s) référencé(s) en base.`);

  let migrated = 0;
  let skipped = 0;
  let missing = 0;
  let failed = 0;

  for (const item of targets) {
    const key = buildR2ObjectKey(item.bucket, item.path);
    const alreadyExists = await existsInR2(s3, bucket, key);
    if (alreadyExists) {
      skipped += 1;
      console.log(`  ⏭️  Déjà présent dans R2 : ${key}`);
      continue;
    }

    if (DRY_RUN) {
      console.log(`  🧪 [DRY-RUN] À migrer : ${key}`);
      migrated += 1;
      continue;
    }

    const { data, error } = await supabase.storage
      .from(item.bucket)
      .download(item.path);

    if (error || !data) {
      missing += 1;
      console.warn(`  ⚠️  Introuvable sur Supabase : ${key} (${error?.message ?? "vide"})`);
      continue;
    }

    try {
      const buffer = Buffer.from(await data.arrayBuffer());
      const contentType = guessContentType(item.path, data.type);
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: buffer,
          ContentType: contentType,
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );
      migrated += 1;
      console.log(`  ✅ Migré : ${key} (${buffer.length} octets, ${contentType})`);
    } catch (uploadError) {
      failed += 1;
      console.error(`  ❌ Échec upload R2 : ${key}`, uploadError);
    }
  }

  console.log("\n── Bilan migration ─────────────────────────");
  console.log(`  Migrés          : ${migrated}`);
  console.log(`  Déjà sur R2     : ${skipped}`);
  console.log(`  Absents source  : ${missing}`);
  console.log(`  Erreurs         : ${failed}`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error("❌ Erreur fatale migration storage :", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
