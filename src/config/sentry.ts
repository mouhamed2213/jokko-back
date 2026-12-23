import dns from "node:dns";
import * as Sentry from "@sentry/node";
import { env } from "./env-config.js";
import { logger } from "./logger.js";

const SENSITIVE_HEADER_KEYS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-csrf-token",
]);

const SENSITIVE_FIELD_PATTERN =
  /(password|passphrase|secret|token|authorization|cookie|apikey|api_key)/i;

let sentryActive = false;

/**
 * Sentry n'est actif qu'en production lorsqu'un DSN valide est configuré.
 * En développement local et en CI (test), aucun événement n'est jamais envoyé.
 */
export function shouldEnableSentry(dsn: string | undefined, mode: string): boolean {
  const trimmed = (dsn ?? "").trim();
  return mode === "production" && trimmed.length > 0 && /^https?:\/\//i.test(trimmed);
}

/**
 * Supprime les en-têtes et champs sensibles (cookies, tokens, mots de passe)
 * avant tout envoi vers Sentry (principe de minimisation / zéro fuite PII).
 */
export function sanitizeRecord(
  input: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!input || typeof input !== "object") return input;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (
      SENSITIVE_HEADER_KEYS.has(key.toLowerCase()) ||
      SENSITIVE_FIELD_PATTERN.test(key)
    ) {
      cleaned[key] = "[Filtered]";
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      cleaned[key] = sanitizeRecord(value as Record<string, unknown>);
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export function sanitizeSentryEvent<T extends { request?: { headers?: Record<string, unknown>; cookies?: unknown; data?: unknown }; extra?: Record<string, unknown> }>(
  event: T,
): T {
  if (event.request) {
    if (event.request.headers) {
      event.request.headers = sanitizeRecord(event.request.headers);
    }
    if ("cookies" in event.request) {
      delete event.request.cookies;
    }
    if (event.request.data && typeof event.request.data === "object" && !Array.isArray(event.request.data)) {
      event.request.data = sanitizeRecord(event.request.data as Record<string, unknown>);
    }
  }
  if (event.extra) {
    event.extra = sanitizeRecord(event.extra);
  }
  return event;
}

export function initSentry(): boolean {
  if (sentryActive) return true;
  if (!shouldEnableSentry(env.sentry.dsn, env.mode)) {
    return false;
  }

  try {
    // Préfère IPv4 en premier : certains blocs IPv6 VPS (ex. OVH) reçoivent un 403
    // du pare-feu Google Cloud devant ingest.de.sentry.io alors qu'IPv4 passe.
    dns.setDefaultResultOrder("ipv4first");

    Sentry.init({
      dsn: env.sentry.dsn,
      environment: env.sentry.environment,
      release: env.sentry.release,
      tracesSampleRate: 0,
      beforeSend(event) {
        return sanitizeSentryEvent(event as Parameters<typeof sanitizeSentryEvent>[0]) as typeof event;
      },
    });
    sentryActive = true;
    logger.info("🛡️ Sentry Error Monitoring activé", {
      environment: env.sentry.environment,
    });
    return true;
  } catch (error) {
    logger.warn("Impossible d'initialiser Sentry (mode dégradé actif)", {
      error: error instanceof Error ? error.message : "Erreur inconnue",
    });
    return false;
  }
}

export interface ServerExceptionContext {
  errorId?: string;
  url?: string;
  method?: string;
  userId?: number;
  shopId?: number;
  role?: string;
}

/**
 * Capture uniquement les erreurs techniques inattendues (5xx / exceptions non gérées).
 * Ne lève jamais d'exception vers l'appelant.
 */
export function captureServerException(
  error: unknown,
  context: ServerExceptionContext = {},
): void {
  if (!sentryActive) return;

  try {
    Sentry.withScope((scope) => {
      if (context.errorId) scope.setTag("errorId", context.errorId);
      if (context.method) scope.setTag("http.method", context.method);
      if (context.role) scope.setTag("actor.role", context.role);
      if (context.shopId) scope.setTag("shopId", String(context.shopId));
      if (context.userId) {
        scope.setUser({ id: String(context.userId) });
      }
      scope.setExtras(
        sanitizeRecord({
          errorId: context.errorId,
          url: context.url,
          method: context.method,
          shopId: context.shopId,
        }) ?? {},
      );
      Sentry.captureException(error);
    });
  } catch {
    // Dégradation gracieuse : Sentry ne doit jamais faire échouer le traitement d'erreur
  }
}
