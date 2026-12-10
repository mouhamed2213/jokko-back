-- Add countryCode to shops (default SN for Senegal / UEMOA)
ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "countryCode" TEXT NOT NULL DEFAULT 'SN';

CREATE INDEX IF NOT EXISTS "shops_countryCode_idx" ON "shops"("countryCode");
