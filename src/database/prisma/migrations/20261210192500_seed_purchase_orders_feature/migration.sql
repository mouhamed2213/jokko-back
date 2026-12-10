-- Seed PURCHASE_ORDERS feature and attach to PRO + PREMIUM plans
-- (Separated into its own migration because PostgreSQL requires new enum values
-- added via ALTER TYPE ... ADD VALUE to be committed before being used in INSERT.)
INSERT INTO "features" ("code", "name", "description")
VALUES ('PURCHASE_ORDERS', 'Commandes & Réapprovisionnements', 'Bons de commande fournisseurs WhatsApp/A4 et réapprovisionnement groupé multi-produits')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "plan_features" ("planId", "featureId")
SELECT p."id", f."id"
FROM "plans" p
CROSS JOIN "features" f
WHERE p."code" IN ('PRO', 'PREMIUM')
  AND f."code" = 'PURCHASE_ORDERS'
ON CONFLICT DO NOTHING;
