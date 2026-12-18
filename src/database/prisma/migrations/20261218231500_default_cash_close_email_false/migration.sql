-- Opt-in par défaut pour le rapport e-mail de clôture de caisse (maîtrise du quota e-mail)
ALTER TABLE "shops" ALTER COLUMN "cashCloseEmailEnabled" SET DEFAULT false;
