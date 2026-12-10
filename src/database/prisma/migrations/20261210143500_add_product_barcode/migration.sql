-- AlterTable
ALTER TABLE "products"
ADD COLUMN IF NOT EXISTS "barcode" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "products_shopId_barcode_idx" ON "products"("shopId", "barcode");
