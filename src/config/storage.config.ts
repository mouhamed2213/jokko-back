import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import multer from "multer";
import { env } from "./env-config.js";

export const LOGO_BUCKET = "logos";
export const PRODUCT_BUCKET = "products";
export const HELP_VIDEO_BUCKET = "help-videos";

let supabaseClient: SupabaseClient | null = null;

/**
 * Initialise le client Supabase Storage à la demande.
 * Permet de tourner en production avec STORAGE_PROVIDER=r2 sans dépendre
 * des variables SUPABASE_URL / SUPABASE_SECRET_KEY.
 */
export function getSupabaseClient(): SupabaseClient {
  if (supabaseClient) return supabaseClient;
  if (!env.storage.superbaseUrl || !env.storage.superbaseSecretKey) {
    throw new Error(
      "SUPABASE_URL et SUPABASE_SECRET_KEY sont requis lorsque STORAGE_PROVIDER=supabase.",
    );
  }
  supabaseClient = createClient(
    env.storage.superbaseUrl,
    env.storage.superbaseSecretKey,
  );
  return supabaseClient;
}

// Multer en mémoire vive (limite stricte de 5 Mo pour les images)
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

// Multer pour les tutoriels vidéo du Centre d'aide (limite 40 Mo)
export const videoUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 40 * 1024 * 1024,
  },
});
