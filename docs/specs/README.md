# Spécifications Produit & Techniques — Jokko Business

Ce dossier contient les **spécifications officielles** (PRD + Technical Spec) de chaque domaine métier de **Jokko Business**.

## Pourquoi ces specs existent
Dans 6 mois ou 1 an, avant de lancer une nouvelle fonctionnalité ou une V2 :
1. **Ouvrir la spec concernée** pour vérifier les **règles métier invariantes** (ce qu'il ne faut surtout pas casser : atomicité stock, caisse, droits par forfait, etc.).
2. **Consulter la section « Hors périmètre & Pistes V2 »** pour décider en connaissance de cause ce qui mérite d'être développé ensuite.
3. **Mettre à jour la spec** dans le même commit/PR que le code, pour que la documentation reste toujours la source de vérité.

---

## Index des spécifications

| # | Domaine / Feature | Statut | Version | Plans concernés | Fichier |
| :-: | :--- | :---: | :---: | :--- | :--- |
| 01 | Ventes, Paiements mixtes & Caisse | En production | v1.1 | Tous (Rapport e-mail opt-in : Pro+) | [01-ventes-paiements-mixtes-et-caisse.md](./01-ventes-paiements-mixtes-et-caisse.md) |
| 02 | Catalogue, Stock & Scan code-barres | En production | v1.0 | Tous (Quota produits par plan) | [02-catalogue-stock-et-scan-code-barres.md](./02-catalogue-stock-et-scan-code-barres.md) |
| 03 | Facturation, Branding & Proformas | En production | v1.0 | A4 marque blanche : Starter+ · Proforma : Pro+ | [03-facturation-proformas-et-branding.md](./03-facturation-proformas-et-branding.md) |
| 04 | Clients, Créances & Relance WhatsApp | En production | v1.0 | Tous | [04-clients-creances-et-relance-whatsapp.md](./04-clients-creances-et-relance-whatsapp.md) |
| 05 | Fournisseurs, Dettes & Réapprovisionnements | En production | v1.0 | Liste A4 : Tous · Commandes groupées : Pro+ | [05-fournisseurs-dettes-et-reapprovisionnements.md](./05-fournisseurs-dettes-et-reapprovisionnements.md) |
| 06 | Abonnements, Forfaits & Multi-boutiques | En production | v1.0 | Tous (Multi-boutiques : Pro+) | [06-abonnements-forfaits-et-multi-boutiques.md](./06-abonnements-forfaits-et-multi-boutiques.md) |
| 07 | Onboarding Secteurs, Zone UEMOA & Super Admin | En production | v1.0 | Tous + Super Admin | [07-onboarding-secteurs-uemoa-et-super-admin.md](./07-onboarding-secteurs-uemoa-et-super-admin.md) |
| 08 | PWA Installable, Sécurité, Résilience & Sentry | En production | v1.2 | Tous | [08-pwa-securite-et-architecture-prod.md](./08-pwa-securite-et-architecture-prod.md) |
| 09 | Super Admin, Analytics SaaS & Gouvernance | En production | v1.2 | Super Admin | [09-super-admin-et-gouvernance-plateforme.md](./09-super-admin-et-gouvernance-plateforme.md) |
| 10 | Analytics, Bénéfices & Sécurité des comptes | En production | v1.0 | Pro / Signature (Analytics) · Tous (Sécurité) | [10-analytics-et-securite-comptes.md](./10-analytics-et-securite-comptes.md) |
