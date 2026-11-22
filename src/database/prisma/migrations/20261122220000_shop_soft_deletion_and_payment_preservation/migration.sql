-- AlterTable: add 30-day soft deletion schedule fields on shops
ALTER TABLE "shops"
ADD COLUMN "deletionRequestedAt" TIMESTAMP(3),
ADD COLUMN "deletionScheduledAt" TIMESTAMP(3),
ADD COLUMN "deletionReason" TEXT;

-- AlterTable: preserve billing payments (OHADA accounting) when shop/subscription is purged
ALTER TABLE "payments"
DROP CONSTRAINT IF EXISTS "payments_shopOwnerId_fkey",
DROP CONSTRAINT IF EXISTS "payments_subscriptionId_fkey",
ALTER COLUMN "shopOwnerId" DROP NOT NULL,
ALTER COLUMN "subscriptionId" DROP NOT NULL;

ALTER TABLE "payments"
ADD CONSTRAINT "payments_shopOwnerId_fkey" FOREIGN KEY ("shopOwnerId") REFERENCES "shop_owners"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "payments_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
