-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ShopBusinessType') THEN
    CREATE TYPE "ShopBusinessType" AS ENUM (
      'GENERAL_STORE',
      'SUPERMARKET',
      'HARDWARE',
      'PHARMACY',
      'COSMETICS',
      'FASHION',
      'ELECTRONICS',
      'RESTAURANT',
      'WHOLESALE',
      'OTHER'
    );
  END IF;
END $$;

-- AlterTable
ALTER TABLE "shops"
ADD COLUMN IF NOT EXISTS "businessType" "ShopBusinessType" NOT NULL DEFAULT 'GENERAL_STORE';

-- CreateIndex
CREATE INDEX IF NOT EXISTS "shops_businessType_idx" ON "shops"("businessType");
