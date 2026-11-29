-- AlterTable: add NINEA, RCCM, invoice customization and Pro/Signature stamp on shops
ALTER TABLE "shops"
ADD COLUMN "ninea" TEXT,
ADD COLUMN "rccm" TEXT,
ADD COLUMN "invoiceTemplate" TEXT NOT NULL DEFAULT 'CLASSIC',
ADD COLUMN "invoicePrimaryColor" TEXT NOT NULL DEFAULT '#0b7a5a',
ADD COLUMN "invoiceFooterText" TEXT,
ADD COLUMN "invoiceShowLogo" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "invoiceShowNineaRccm" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "invoiceShowCashier" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "invoiceShowNotes" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "invoiceShowSignatureBox" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "invoiceStampUrl" TEXT;
