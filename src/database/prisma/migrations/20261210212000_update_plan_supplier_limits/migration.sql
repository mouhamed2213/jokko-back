-- Update supplier limits: FREE -> 5 suppliers, BASIC (Starter) -> unlimited
UPDATE "plans" SET "maxSuppliers" = 5 WHERE "code" = 'FREE';
UPDATE "plans" SET "maxSuppliers" = NULL WHERE "code" = 'BASIC';
