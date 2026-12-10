---
type: spec
projet: jokko-business
feature: Facturation, Branding & Proformas
statut: En production
version: "1.0"
derniere_maj: "2026-12-10"
---

# Feature : Facturation A4 / Ticket, Branding & Factures Proforma

**Statut :** En production  
**Version :** 1.0  
**Dernière mise à jour :** 2026-12-10  
**Modules concernés :** Backend (`src/modules/proformas/`, `src/helpers/invoice-branding.ts`) | Frontend (`src/pages/Invoices.tsx`, `src/features/proformas/`, `src/utils/invoiceTemplates/`, `src/features/shops/components/InvoiceCustomizationCard.tsx`) | DB (`Sale`, `Proforma`, `ProformaItem`, `Shop`)

---

## 1. Objectif & Problème résolu (PRD)
* **Problème utilisateur :** Les commerçants ont besoin de remettre un justificatif crédible à leurs clients (ticket thermique au comptoir ou facture A4 sur WhatsApp avec logo, NINEA/IFU/NIF et cachet), et de produire des **devis / factures proforma** avant paiement sans bloquer ni déduire leur stock.
* **Objectif de la feature :** Offrir 4 modèles de factures A4 professionnels personnalisables, des tickets 58mm/80mm, et un cycle complet **Proforma (`PRO-YYYY-XXXXX`) → Conversion en vente définitive en 1 clic**.
* **Hors périmètre (V1 — pistes V2) :**
  * Pas de facturation électronique fiscale normalisée État (ex. `MECeF` Bénin ou `FNE` Côte d'Ivoire pour entreprises assujetties TVA).
  * Pas de calcul automatique de TVA multi-taux par ligne.
  * Pas d'envoi d'e-mail direct de facture depuis le serveur (partage PDF via WhatsApp ou téléchargement local).

---

## 2. Accès, Rôles & Forfaits
* **Rôles autorisés :** `ADMIN` et `EMPLOYEE` émettent des factures et proformas ; seul `ADMIN` personnalise le branding (modèle, couleur, cachet, pied de page) et supprime une proforma.
* **Forfaits concernés :**
  * `FREE` : Tickets 58/80mm + Facture A4 modèle `CLASSIC` avec filigrane Jokko.
  * `BASIC` (Starter) : 4 modèles A4 marque blanche (sans filigrane), couleur, logo, NINEA/IFU/NIF, RCCM, pied de page.
  * `PRO` & `PREMIUM` : **Cachet / signature numérique** sur facture + **Module complet Factures Proforma (`PROFORMA_INVOICES`)**.

---

## 3. Règles métier (invariantes)
* **Règle 1 (Zéro impact stock sur Proforma) :** La création, modification ou suppression d'une `Proforma` **ne modifie jamais** `Product.quantity` ni `CashRegister`.
* **Règle 2 (Numérotation dédiée) :** Chaque proforma reçoit un numéro séquentiel unique par boutique au format `PRO-YYYY-00001`.
* **Règle 3 (Expiration calculée) :** Si `validUntil` est dépassée et que le statut stocké est `DRAFT` ou `SENT`, le statut effectif calculé devient `EXPIRED`.
* **Règle 4 (Conversion atomique via `SaleService`) :** La conversion d'une proforma en vente délègue à `SaleService.createSale` (donc mêmes règles strictes : caisse ouverte obligatoire, vérification stock, paiements mixtes, génération `invoiceNumber`), lie `convertedSaleId` et fige la proforma en statut `CONVERTED` (non reconvertible).
* **Règle 5 (Sécurité XSS) :** Tous les champs texte injectés dans les templates HTML A4/ticket (nom boutique, client, produits, notes) sont systématiquement échappés (`escapeHtml`).

---

## 4. Flux principal (Happy Path — Proforma)
1. Sur `/invoices` → sous-onglet **Proformas** (ou bouton **+ Proforma**), l'utilisateur recherche et ajoute les produits du catalogue (ou crée un client à la volée sans quitter le modal, ou choisit un client passager).
2. Il fixe la date de validité et enregistre (`POST /api/v1/proformas`).
3. Il télécharge le PDF A4 (`FACTURE PROFORMA`, sans lignes « Payé / Reste dû ») et le partage en 1 clic sur WhatsApp.
4. Quand le client confirme son achat : clic sur **Convertir en vente** → choix du paiement (Espèces, Wave, OM, mixte ou crédit) → `POST /api/v1/proformas/:id/convert` crée la vente réelle, met à jour le stock et la caisse.

---

## 5. Cas limites & Gestion d'erreurs (Edge Cases)
| Situation | Comportement attendu |
| :--- | :--- |
| Conversion d'une proforma déjà `CONVERTED` ou `CANCELLED` | Erreur `400` explicite, aucune double vente possible |
| Conversion alors que la caisse est fermée | Erreur `400` (« La caisse est fermée ») avant toute écriture |
| Produit devenu en rupture entre le devis et la conversion | Transaction annulée (`400`) avec nom du produit insuffisant |
| Accès `POST /proformas` sur plan `FREE` ou `BASIC` | Erreur `403` côté backend (`assertProformaAccess`) + modal d'upgrade côté front |
| Impression PDF sur mobile / réseau lent | `jspdf` et `html2canvas` chargés à la demande (lazy-load) pour ne pas ralentir l'app |

---

## 6. Impacts techniques (Tech Spec)
* **Modèles Prisma :** `Proforma`, `ProformaItem`, `ProformaStatus` (`DRAFT`, `SENT`, `ACCEPTED`, `CONVERTED`, `EXPIRED`, `CANCELLED`), `FeatureCode.PROFORMA_INVOICES`, champs branding sur `Shop`.
* **Endpoints API :** `GET/POST /api/v1/proformas`, `GET/PUT/DELETE /api/v1/proformas/:id`, `PATCH /api/v1/proformas/:id/status`, `POST /api/v1/proformas/:id/convert`.
* **Architecture Frontend :** `src/utils/invoiceTemplates/` (4 templates modulaires `classic`, `modern`, `compact`, `executive` + `thermal.ts` + tests), `src/features/proformas/`.

---

## 7. Critères d'acceptation & Pistes V2 (dans 6 mois)
- [x] Les 4 modèles A4 supportent Facture définitive et Facture Proforma.
- [x] Conversion en vente atomique sans duplication de logique métier.
- [x] Tests unitaires back (`proforma.validation.test.ts`) et front (`invoiceTemplates/index.test.ts`) verts.
- **Pistes V2 à évaluer plus tard :** Bons de livraison (BL) sans prix, avoirs / notes de crédit, connecteur fiscal `FNE`/`MECeF` si montée en gamme vers les PME assujetties TVA.
