-- AlterEnum
ALTER TYPE "FeatureCode" ADD VALUE IF NOT EXISTS 'PROFORMA_INVOICES';

-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProformaStatus') THEN
    CREATE TYPE "ProformaStatus" AS ENUM ('DRAFT', 'SENT', 'CONVERTED', 'EXPIRED', 'CANCELLED');
  END IF;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "proformas" (
  "id" SERIAL NOT NULL,
  "shopId" INTEGER NOT NULL,
  "userId" INTEGER,
  "clientId" INTEGER,
  "proformaNumber" TEXT NOT NULL,
  "customerName" TEXT,
  "customerPhone" TEXT,
  "totalAmount" DOUBLE PRECISION NOT NULL,
  "status" "ProformaStatus" NOT NULL DEFAULT 'DRAFT',
  "validUntil" TIMESTAMP(3),
  "note" TEXT,
  "convertedSaleId" INTEGER,
  "convertedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "proformas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "proforma_items" (
  "id" SERIAL NOT NULL,
  "proformaId" INTEGER NOT NULL,
  "productId" INTEGER,
  "productName" TEXT NOT NULL,
  "productImageUrl" TEXT,
  "quantity" INTEGER NOT NULL,
  "unitPrice" DOUBLE PRECISION NOT NULL,
  "soldUnit" "PackagingUnit" NOT NULL DEFAULT 'PIECE',
  "soldQuantity" INTEGER,
  "soldUnitPrice" DOUBLE PRECISION,
  "totalAmount" DOUBLE PRECISION NOT NULL,

  CONSTRAINT "proforma_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "proformas_convertedSaleId_key" ON "proformas"("convertedSaleId");
CREATE UNIQUE INDEX IF NOT EXISTS "proformas_shopId_proformaNumber_key" ON "proformas"("shopId", "proformaNumber");
CREATE INDEX IF NOT EXISTS "proformas_shopId_createdAt_idx" ON "proformas"("shopId", "createdAt");
CREATE INDEX IF NOT EXISTS "proformas_shopId_status_idx" ON "proformas"("shopId", "status");
CREATE INDEX IF NOT EXISTS "proformas_clientId_idx" ON "proformas"("clientId");
CREATE INDEX IF NOT EXISTS "proforma_items_proformaId_idx" ON "proforma_items"("proformaId");
CREATE INDEX IF NOT EXISTS "proforma_items_productId_idx" ON "proforma_items"("productId");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proformas_shopId_fkey') THEN
    ALTER TABLE "proformas" ADD CONSTRAINT "proformas_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proformas_userId_fkey') THEN
    ALTER TABLE "proformas" ADD CONSTRAINT "proformas_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proformas_clientId_fkey') THEN
    ALTER TABLE "proformas" ADD CONSTRAINT "proformas_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proformas_convertedSaleId_fkey') THEN
    ALTER TABLE "proformas" ADD CONSTRAINT "proformas_convertedSaleId_fkey" FOREIGN KEY ("convertedSaleId") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proforma_items_proformaId_fkey') THEN
    ALTER TABLE "proforma_items" ADD CONSTRAINT "proforma_items_proformaId_fkey" FOREIGN KEY ("proformaId") REFERENCES "proformas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proforma_items_productId_fkey') THEN
    ALTER TABLE "proforma_items" ADD CONSTRAINT "proforma_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
