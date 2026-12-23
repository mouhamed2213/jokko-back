import dotenv from "dotenv";

// Charge le fichier .env s'il existe (en local)
// Sur VPS, On utilise pm2
dotenv.config();

const data = process.env;
const trustProxyHops = Number(data.TRUST_PROXY_HOPS || 0);

const storageProvider =
  data.STORAGE_PROVIDER?.toLowerCase() === "r2" ? "r2" : "supabase";
const r2PublicUrl = (data.R2_PUBLIC_URL || "").replace(/\/+$/, "");
const supabasePublicBucketsUrl = data.SUPABASE_URL
  ? `${data.SUPABASE_URL.replace(/\/+$/, "")}/storage/v1/object/public`
  : "";

export const env = {
  server: data.SERVER || "http://localhost",
  port: Number(data.PORT) || 3000,
  // Nombre de reverse proxies de confiance devant Express (0 par défaut).
  trustProxyHops: Number.isInteger(trustProxyHops) && trustProxyHops > 0 ? trustProxyHops : 0,
  logLevel: data.LOG_LEVEL || "info",
  db: {
    url: data.DATABASE_URL!,
    directUrl: data.DIRECT_URL!,
  },
  secret: {
    jwt: data.JWT_SECRET!,
    ADMIN_EMAIL: data.ADMIN_EMAIL!,
    ADMIN_PASSWORD: data.ADMIN_PASSWORD!,
  },
  storage: {
    provider: storageProvider as "supabase" | "r2",
    superbaseUrl: data.SUPABASE_URL || "",
    superbaseSecretKey: data.SUPABASE_SECRET_KEY || "",
    r2: {
      endpoint: data.R2_ENDPOINT || "",
      accessKeyId: data.R2_ACCESS_KEY_ID || "",
      secretAccessKey: data.R2_SECRET_ACCESS_KEY || "",
      bucket: data.R2_BUCKET || "",
      publicUrl: r2PublicUrl,
    },
    publicBucketsUrl:
      storageProvider === "r2" ? r2PublicUrl : supabasePublicBucketsUrl,
  },
  mail: {
    token: data.MAILTRAP_TOKEN,
    fromEmail: data.MAILTRAP_FROM_EMAIL || data.MAIL_FROM,
    fromName: data.MAILTRAP_FROM_NAME || "Jokko Business",
    contactEmail: data.MAILTRAP_CONTACT_EMAIL || data.ADMIN_EMAIL,
    textInboxId: data.MAILTRAP_TEXT_INBOX_ID ? Number(data.MAILTRAP_TEXT_INBOX_ID) : undefined,
  },
  log: {
    LogLevel: data.LOG_LEVEL,
  },
  sentry: {
    dsn: (data.SENTRY_DSN || "").trim(),
    environment: (data.SENTRY_ENVIRONMENT || data.NODE_ENV || "development").trim(),
    release: (data.SENTRY_RELEASE || "").trim() || undefined,
  },
  frontendUrl: data.FRONTEND_URL,
  mode: data.NODE_ENV || "development",
};
