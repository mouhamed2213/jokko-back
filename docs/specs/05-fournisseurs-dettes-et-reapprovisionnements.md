---
type: spec
projet: jokko-business
feature: Fournisseurs, Dettes & Réapprovisionnements
statut: En production
version: "1.0"
derniere_maj: "2026-12-10"
---

# Feature : Fournisseurs, Dettes & Réapprovisionnements groupés (A4 & WhatsApp)

**Statut :** En production  
**Version :** 1.0  
**Dernière mise à jour :** 2026-12-10  
**Modules concernés :** Backend (`src/modules/suppliers/`, `src/modules/purchase-orders/`) | Frontend (`src/pages/Suppliers.tsx`, `src/pages/Restock.tsx`, `src/features/purchase-orders/`) | DB (`Supplier`, `SupplierDebt`, `SupplierPayment`, `PurchaseOrder`, `PurchaseOrderItem`)

---

## 1. Objectif & Problème résolu (PRD)
* **Problème utilisateur :** Les commerçants ont besoin de savoir en 1 coup d'œil quels produits manquent, pouvoir partir chez le grossiste avec une liste papier claire à cocher, commander sur WhatsApp et réceptionner une livraison de 15–30 articles en une seule fois sans saisir 15 entrées de stock ni créer 15 dettes séparées.
* **Objectif de la feature :** Réunir dans `/stock/restock` :
  1. Une vue **« À réapprovisionner »** (produits `quantity <= alertThreshold`) imprimable en **A4 fond blanc avec cases à cocher `[ ]` sans photos** ;
  2. Des **Bons de commande & Réapprovisionnements groupés (`CMD-YYYY-XXXX`)** envoyables sur WhatsApp, imprimables en A4, et réceptionnables en 1 clic (avec ajustement des quantités reçues, mise à jour du prix d'achat, paiements mixtes et **1 seule dette fournisseur**).
* **Hors périmètre (V1 — pistes V2) :**
  * Pas de réceptions partielles multiples sur un même bon (un bon passe de `DRAFT`/`ORDERED` à `RECEIVED` en une seule réception, en permettant d'ajuster les quantités réellement livrées).
  * Pas de calcul automatique du coût moyen pondéré (CMP) — V1 propose une mise à jour directe optionnelle du dernier prix d'achat (`purchasePrice` / `packPurchasePrice`).
  * Pas de portail fournisseur externe.

---

## 2. Accès, Rôles & Forfaits
* **Rôles autorisés :** `ADMIN` et `EMPLOYEE` consultent les suggestions, créent/réceptionnent les réapprovisionnements et paient les dettes ; seul `ADMIN` supprime un fournisseur.
* **Forfaits concernés :**
  * **Fournisseurs & dettes simples** : `FREE` (jusqu'à **5 fournisseurs**), `BASIC` / `PRO` / `PREMIUM` (**fournisseurs illimités**).
  * **Vue « À réapprovisionner » + impression A4 à cocher** (`GET /purchase-orders/suggestions`) : **tous les forfaits**.
  * **Bons de commande & Réapprovisionnement groupé (`PURCHASE_ORDERS`)** : réservés aux forfaits **`PRO` & `PREMIUM`** (vérifié côté API via `assertPurchaseOrderAccess` + bloqué côté UI avec modal d'upgrade).

---

## 3. Règles métier (invariantes)
* **Règle 1 (Suggestion intelligente) :** `suggestRestockQuantity` calcule une quantité à commander dans l'unité principale du produit pour remonter confortablement au-dessus du seuil d'alerte (`target = max(threshold * 2, threshold + packSize)`).
* **Règle 2 (Réception atomique) :** La réception (`POST /purchase-orders/:id/receive` ou `create` avec `receiveNow: true`) exécute dans **une seule transaction Prisma** : incrément de `Product.quantity` (en pièces), création des `StockMovement` (`IN`), mise à jour optionnelle des `purchasePrice`/`packPurchasePrice`, sorties de `CashRegister` (si ouverte et `deductFromCash`), et création d'**une seule `SupplierDebt`** (+ `SupplierPayment` d'acompte) si reste dû.
* **Règle 3 (Paiements mixtes) :** Règlement fournisseur comptant ou partiel via `normalizePaymentSplits` (`CASH`, `WAVE`, `ORANGE_MONEY`, etc.).
* **Règle 4 (Immutabilité après réception) :** Un bon `RECEIVED` ou `CANCELLED` ne peut plus être modifié, annulé ni réceptionné une deuxième fois.
* **Règle 5 (Feuille A4 sobre) :** Les impressions A4 (liste à réapprovisionner et bon de commande) sont 100 % fond blanc, sans balise `<img>`, avec cases à cocher `[ ]` et échappement HTML complet (`escapeHtml`).

---

## 4. Flux principal (Happy Path)
1. **Préparation :** Sur `/stock/restock`, l'onglet **À réapprovisionner** liste les produits en rupture / stock bas. Le commerçant peut imprimer la feuille A4 à cocher (tous plans) ou sélectionner les articles → **Commander** (`PRO`+).
2. **Commande (`DRAFT` → `ORDERED`) :** Il choisit le fournisseur, ajuste les quantités/unités et crée `CMD-2026-0001`. Un clic sur **Envoyer WhatsApp** ouvre le message formaté et passe automatiquement le bon en `ORDERED`.
3. **Réception (`RECEIVED`) :** À l'arrivée de la livraison, clic sur **Réceptionner** → ajustement des quantités/prix réels → choix du paiement et de la dette unique → validation atomique.
4. **Raccourci livraison directe :** Si la marchandise est déjà en boutique sans commande préalable, cocher **« Réceptionner immédiatement en stock »** à la création du bon.

---

## 5. Cas limites & Gestion d'erreurs (Edge Cases)
| Situation | Comportement attendu |
| :--- | :--- |
| Utilisateur `FREE`/`BASIC` arrivant via `/stock/restock?supplierId=3` | Modal création non ouvert ; affiche directement le modal d'upgrade Pro (+ `403` garanti côté API) |
| Demande de création de dette (`remaining > 0`) sans fournisseur | Rejet `400` (« Un fournisseur est obligatoire pour créer une dette ») |
| Réception avec toutes les quantités reçues à `0` | Rejet `400` par `validateReceiveItems` |
| Ajout d'une nouvelle valeur dans `enum FeatureCode` en migration PostgreSQL | Toujours séparer `ALTER TYPE ... ADD VALUE` et `INSERT INTO "features"` dans **2 migrations distinctes** (règle PostgreSQL `55P04`) |

---

## 6. Impacts techniques (Tech Spec)
* **Modèles Prisma :** `PurchaseOrder`, `PurchaseOrderItem`, `PurchaseOrderStatus`, `FeatureCode.PURCHASE_ORDERS`, `Supplier`, `SupplierDebt`, `SupplierPayment`.
* **Endpoints API :**
  * `GET /api/v1/purchase-orders/suggestions` (tous plans)
  * `GET/POST /api/v1/purchase-orders`, `GET /api/v1/purchase-orders/:id`, `PATCH /:id/order`, `POST /:id/receive`, `PATCH /:id/cancel` (`PRO` + `PREMIUM`)
* **Tests :** `purchase-order.validation.test.ts` (back) + `purchaseOrderPrint.test.ts` (front).

---

## 7. Critères d'acceptation & Pistes V2 (dans 6 mois)
- [x] Impression A4 sobre à cases à cocher accessible à tous les forfaits.
- [x] Gating `PRO`/`PREMIUM` vérifié côté API (`403`) et UI (cadenas + upgrade modal).
- [x] Réception groupée atomique avec dette unique et mise à jour prix d'achat.
- **Pistes V2 à évaluer plus tard :** Réceptions partielles en plusieurs livraisons, calcul du coût moyen pondéré (CMP), scan code-barres direct pendant le pointage de réception dans `PurchaseOrderReceiveModal`.
