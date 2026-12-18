-- Suivi léger de l'activité réelle des utilisateurs (En ligne / DAU / WAU / MAU)
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastActiveAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "users_lastActiveAt_idx" ON "users"("lastActiveAt");
