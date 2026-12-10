---
type: spec
projet: jokko-business
feature: Catalogue, Stock & Scan code-barres
statut: En production
version: "1.0"
derniere_maj: "2026-12-10"
---

# Feature : Catalogue Produits, Stock atomique & Scan code-barres

**Statut :** En production  
**Version :** 1.0  
**Dernière mise à jour :** 2026-12-10  
**Modules concernés :** Backend (`src/modules/products/`, `src/modules/stock/`, `src/helpers/packaging.ts`) | Frontend (`src/pages/Products.tsx`, `src/pages/Stock.tsx`, `src/features/products/components/ProductForm.tsx`, `src/hooks/useBarcodeScanner.ts`, `src/components/BarcodeScannerModal.tsx`) | DB (`Product`, `Category`, `StockMovement`)

---

## 1. Objectif & Problème résolu (PRD)
* **Problème utilisateur :** Les commerçants achètent souvent en cartons/douzaines mais vendent aussi à la pièce ; ils perdent du temps à chercher manuellement leurs produits et font des erreurs d'inventaire.
* **Objectif de la feature :** Suivre tout le stock dans une seule unité atomique fiable (la **pièce**), permettre l'achat/vente en pièce, douzaine ou carton sans erreur de valorisation, et accélérer l'ajout, la recherche et la vente grâce au scan code-barres (caméra smartphone **ou** douchette USB/Bluetooth).
* **Hors périmètre (V1 — pistes V2) :**
  * Pas de génération/impression d'étiquettes code-barres internes pour les produits en vrac (les produits utilisent les codes EAN/UPC déjà imprimés par le fabricant).
  * Pas de gestion de lots ni de dates de péremption (DLC/DLUO — pertinent en V2 pour le secteur Pharmacie / Supérette).
  * Pas de variantes matricielles (taille × couleur pour le secteur Mode).

---

## 2. Accès, Rôles & Forfaits
* **Rôles autorisés :** `ADMIN` crée/modifie/supprime les produits et catégories ; `ADMIN` et `EMPLOYEE` consultent le catalogue, scannent et enregistrent les mouvements de stock.
* **Forfaits concernés :**
  * `FREE` : jusqu'à **20 produits**.
  * `BASIC`, `PRO`, `PREMIUM` : **produits illimités**.
  * **Scan code-barres (caméra + douchette)** : activé sur **tous les forfaits** (argument d'acquisition fort pour les supérettes qui testent en Gratuit).

---

## 3. Règles métier (invariantes)
* **Règle 1 (Stock atomique en pièces) :** `Product.quantity` est **toujours** exprimé en pièces. Pour un carton de 24 pièces, 2 cartons = `48` en base.
* **Règle 2 (Verrouillage du conditionnement) :** Une fois qu'un produit a du stock (`quantity > 0`), son `unitType` et `unitsPerPack` sont verrouillés à l'édition pour éviter toute corruption de valorisation.
* **Règle 3 (Cohérence des prix) :** `salePrice >= purchasePrice` ; `semiWholesalePrice` et `wholesalePrice` (si définis) doivent être compris entre `purchasePrice` et `salePrice`, avec `wholesaleMinQty > semiWholesaleMinQty >= 2`.
* **Règle 4 (Unicité référence & code-barres) :** `reference` et `barcode` (s'ils sont renseignés) sont uniques par boutique parmi les produits actifs (`isActive = true`), insensibles à la casse.
* **Règle 5 (Douchette HID AZERTY-safe) :** Une douchette USB/Bluetooth se comporte comme un clavier rapide (< 50 ms entre caractères + `Enter`). Le listener `useBarcodeScanner` lit `event.code` (`Digit0`–`Digit9`, `Numpad0`–`Numpad9`) pour extraire les vrais chiffres même sur un clavier **AZERTY** sans `Shift`, et reste inactif si un champ texte/input a le focus.
* **Règle 6 (Zéro formulaire imbriqué) :** `BarcodeScannerModal` n'utilise **jamais** de balise `<form>` interne afin de pouvoir être ouvert depuis n'importe quel formulaire (ex. `ProductForm`) sans déclencher de soumission parasite.

---

## 4. Flux principal (Happy Path)
1. **Association du code-barres :** Dans `ProductForm`, le commerçant scanne l'emballage avec sa caméra (`BarcodeScannerModal`) ou sa douchette. Le champ `barcode` se remplit et est sauvegardé sur le produit.
2. **En caisse (`/sales`) :** Un scan douchette ou caméra appelle `findProductByBarcode` (puis fallback `GET /api/v1/products/barcode/:code`), ajoute le produit au panier (ou +1) et joue un bip sonore (`playScanBeep`).
3. **En stock (`/stock`) :** Un scan pré-sélectionne directement le produit dans le formulaire d'entrée/sortie de stock.
4. **Dans le catalogue (`/products`) :** Un scan ouvre/filtre directement la fiche correspondante.

---

## 5. Cas limites & Gestion d'erreurs (Edge Cases)
| Situation | Comportement attendu |
| :--- | :--- |
| Code-barres déjà utilisé par un autre produit actif | Rejet `409`/`400` par `assertUniqueBarcode` avec le nom du produit en conflit |
| Code scanné inconnu en caisse (`/sales`) | Bip d'erreur + toast explicite « Aucun produit trouvé pour le code ... » |
| Caméra refusée ou absente sur PC | `BarcodeScannerModal` bascule proprement sur un champ de saisie manuelle |
| En-tête `Permissions-Policy` en prod | Doit être `camera=(self)` dans `public/_headers` (sinon caméra bloquée par Cloudflare Pages) |
| Suppression d'un produit déjà vendu | Soft-delete (`isActive = false`) pour préserver l'intégrité historique des ventes et factures |

---

## 6. Impacts techniques (Tech Spec)
* **Modèles Prisma :** `Product` (`barcode`, `reference`, `unitType`, `unitsPerPack`, `quantity`, `alertThreshold`, paliers prix, `@@index([shopId, barcode])`), `Category`, `StockMovement`.
* **Endpoints API :**
  * `GET /api/v1/products`, `POST /api/v1/products`, `PUT /api/v1/products/:id`, `DELETE /api/v1/products/:id`
  * `GET /api/v1/products/barcode/:code`
  * `POST /api/v1/stock/entry`, `POST /api/v1/stock/out`, `GET /api/v1/stock`
* **Dépendances & Performance :** `html5-qrcode` est chargé **en lazy-load** (`import("html5-qrcode")`) uniquement à l'ouverture du modal caméra pour ne pas alourdir le bundle initial.

---

## 7. Critères d'acceptation & Pistes V2 (dans 6 mois)
- [x] Scan douchette AZERTY + caméra smartphone opérationnels sur Produits, Ventes et Stock.
- [x] Tests unitaires `barcode.test.ts` et `packaging.test.ts` verts.
- [x] Stockage d'images compatible Supabase (dev) et Cloudflare R2 (prod).
- **Pistes V2 à évaluer plus tard :** Dates de péremption (Pharmacie/Supérette), impression d'étiquettes code-barres thermiques pour produits en vrac, inventaire physique complet par scan.
