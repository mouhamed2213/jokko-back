---
type: spec
projet: jokko-business
feature: Ventes, Paiements mixtes & Caisse
statut: En production
version: "1.1"
derniere_maj: "2026-12-18"
---

# Feature : Ventes, Paiements mixtes & Caisse journalière

**Statut :** En production  
**Version :** 1.1  
**Dernière mise à jour :** 2026-12-18  
**Modules concernés :** Backend (`src/modules/sales/`, `src/modules/cash/`, `src/helpers/payment-splits.ts`) | Frontend (`src/pages/Sales.tsx`, `src/pages/Cash.tsx`, `src/components/PaymentSplitInput.tsx`) | DB (`Sale`, `SaleItem`, `SalePayment`, `CashRegister`, `CashTransaction`)

---

## 1. Objectif & Problème résolu (PRD)
* **Problème utilisateur :** Les commerçants en Afrique de l'Ouest encaissent souvent une même vente avec plusieurs moyens de paiement (ex. 40 000 FCFA en Espèces + 28 000 FCFA via Wave), vendent au détail comme en carton/gros, et perdent de l'argent le soir faute de contrôle rigoureux de la caisse physique.
* **Objectif de la feature :** Garantir une caisse ouverte avant tout encaissement, calculer automatiquement le juste prix (détail / demi-gros / gros), ventiler chaque encaissement par moyen de paiement, détecter immédiatement les écarts de caisse à la clôture et informer le propriétaire par WhatsApp ou e-mail.
* **Hors périmètre (V1 — pistes V2) :**
  * Pas de vente hors-ligne synchronisée différée (le réseau est requis pour garantir l'unicité du stock et de la caisse).
  * Pas de remise globale en pourcentage ou de coupons promotionnels.
  * Pas de gestion multi-caisses simultanées au sein d'une même boutique (1 seule caisse ouverte par boutique à la fois).
  * Pas de TVA par ligne de vente (boutiques majoritairement au régime forfaitaire / impôt synthétique en zone UEMOA).

---

## 2. Accès, Rôles & Forfaits
* **Rôles autorisés :** `ADMIN` et `EMPLOYEE` peuvent ouvrir la caisse, enregistrer des ventes et clôturer la caisse. Seul `ADMIN` peut annuler une vente ou activer/désactiver le rapport e-mail dans les paramètres.
* **Forfaits concernés :**
  * `FREE` : jusqu'à **10 ventes / mois**, caisse journalière, paiements mixtes, comptage physique & partage WhatsApp.
  * `BASIC`, `PRO`, `PREMIUM` : **ventes illimitées**.
  * **Rapport e-mail automatique de clôture** : réservé à **`PRO` & `PREMIUM`**, **désactivé par défaut (`cashCloseEmailEnabled = false`, opt-in)** et modifiable **uniquement par `ADMIN`** (maîtrise du quota e-mail + protection anti-désactivation par les employés).

---

## 3. Règles métier (invariantes)
* **Règle 1 (Caisse obligatoire) :** Aucune vente ne peut être enregistrée si aucune `CashRegister` avec `status = "OPEN"` n'existe pour la boutique.
* **Règle 2 (Atomicité vente) :** La création d'une vente, la décrémentation du stock (en pièces), la création des `StockMovement` (`OUT`), des `SalePayment` et des `CashTransaction` (`IN`) s'exécutent dans **une seule transaction Prisma**.
* **Règle 3 (Paiements mixtes) :** Via `normalizePaymentSplits`, le total des paiements répartis (`CASH`, `WAVE`, `ORANGE_MONEY`, `CARD`, `TRANSFER`, `OTHER`) doit être `<= totalAmount`. Deux lignes de même méthode sont fusionnées proprement.
* **Règle 4 (Vente à crédit) :** Si `totalPaid < totalAmount`, un client identifié est fortement recommandé (ou `customerName`), le statut passe à `PARTIAL` (si `totalPaid > 0`) ou `UNPAID` (si `totalPaid === 0`), et `remaining = totalAmount - totalPaid`.
* **Règle 5 (Stock jamais négatif) :** Chaque ligne vérifie que `product.quantity >= qtyInPieces` avant décrémentation.
* **Règle 6 (Écart de caisse) :** À la clôture, l'écart physique est calculé strictement sur les espèces attendues : `discrepancy = countedAmount - expectedCash` (négatif = manquant, positif = excédent, 0 = caisse juste).
* **Règle 7 (E-mail non bloquant) :** L'envoi du rapport de clôture par e-mail est asynchrone et **ne doit jamais bloquer ni faire échouer** la clôture de caisse en base si le serveur SMTP/Mailtrap est indisponible.

---

## 4. Flux principal (Happy Path)
1. Le caissier ouvre la caisse du jour (`POST /api/v1/cash/open`) avec son fond de caisse (`openingAmount`).
2. Sur `/sales`, il ajoute les articles (clic, recherche ou scan code-barres) et choisit le conditionnement (`PIECE`, `DOZEN`, `CARTON`). Le prix unitaire s'adapte automatiquement au palier atteint.
3. Il sélectionne le règlement (simple ou mixte via `PaymentSplitInput`) et valide (`POST /api/v1/sales`).
4. Le backend valide le quota mensuel, déduit le stock, génère `invoiceNumber`, crédite la caisse par méthode et renvoie la vente + facture prête à imprimer / partager sur WhatsApp.
5. Le soir, sur `/cash`, le caissier saisit le montant compté en espèces (`countedAmount`) et clique **Clôturer la caisse** (`POST /api/v1/cash/close`).
6. Le backend fige `closingAmount`, `countedAmount`, `discrepancy`, passe la caisse à `CLOSED`, et déclenche l'e-mail récapitulatif au propriétaire si plan `PRO`/`PREMIUM` et `cashCloseEmailEnabled = true`.

---

## 5. Cas limites & Gestion d'erreurs (Edge Cases)
| Situation | Comportement attendu |
| :--- | :--- |
| Vente tentée alors que la caisse est fermée | Erreur `400` explicite (« La caisse est fermée ») + bandeau d'alerte sur `/sales` |
| Quota mensuel `FREE` atteint (10 ventes) | Erreur `403` + modal d'upgrade vers Starter |
| Stock insuffisant au moment de la validation | Rollback complet de la transaction + erreur `400` précisant le produit |
| Somme des paiements mixtes > total panier | Rejeté par `normalizePaymentSplits` (`400`) |
| Fermeture de caisse sans saisir `countedAmount` | Autorisé (`countedAmount = null`, `discrepancy = null`), clôture normale |
| Annulation d'une vente (`ADMIN` uniquement) | Remet les pièces en stock, crée un mouvement inverse et met la vente en `CANCELLED` |

---

## 6. Impacts techniques (Tech Spec)
* **Modèles Prisma :** `Sale`, `SaleItem`, `SalePayment`, `CashRegister` (`countedAmount`, `discrepancy`), `CashTransaction`, `Shop.cashCloseEmailEnabled`.
* **Endpoints API :**
  * `POST /api/v1/sales`, `GET /api/v1/sales`, `POST /api/v1/sales/:id/pay`, `PATCH /api/v1/sales/:id/cancel`
  * `GET /api/v1/cash/current`, `POST /api/v1/cash/open`, `POST /api/v1/cash/transactions`, `POST /api/v1/cash/close`, `GET /api/v1/cash/history`
* **Helpers & Services clés :**
  * `src/helpers/payment-splits.ts` (+ tests)
  * `src/helpers/packaging.ts` (`computePriceForUnit`, `resolveUnitsPerPack`)
  * `src/modules/cash/cash-close-report.service.ts` (+ tests XSS & écarts)
  * Front : `src/utils/cashCloseWhatsApp.ts`, `src/utils/paymentMethods.ts`

---

## 7. Critères d'acceptation & Pistes V2 (dans 6 mois)
- [x] Paiements mixtes validés en back (`normalizePaymentSplits`) et ventilés en caisse.
- [x] Clôture physique avec calcul d'écart + partage WhatsApp + e-mail automatique Pro/Signature.
- [x] Tests unitaires et d'intégration HTTP verts.
- **Pistes V2 à évaluer plus tard :** Remises par ligne/panier (avec plafond configurable par l'admin), multi-caisses simultanées pour les grandes supérettes, TVA optionnelle par produit pour les PME assujetties.
