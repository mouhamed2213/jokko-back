---
type: spec
projet: jokko-business
feature: Onboarding Secteurs, Zone UEMOA & Super Admin
statut: En production
version: "1.0"
derniere_maj: "2026-12-10"
---

# Feature : Onboarding Sectoriel, Ouverture UEMOA & Pilotage Super Admin

**Statut :** En production  
**Version :** 1.0  
**Dernière mise à jour :** 2026-12-10  
**Modules concernés :** Backend (`src/helpers/business-type.ts`, `src/modules/shops/shop.service.ts`, `src/modules/super-admin/`) | Frontend (`src/utils/businessTypes.ts`, `src/utils/uemoaCountries.ts`, `src/components/PhoneInput.tsx`, `src/pages/Register.tsx`, `src/pages/Settings.tsx`, `src/pages/superAdmin/`) | DB (`Shop.businessType`, `Shop.countryCode`, `ShopBusinessType`)

---

## 1. Objectif & Problème résolu (PRD)
* **Problème utilisateur :**
  1. Un commerçant qui crée un compte face à un catalogue vide abandonne vite ;
  2. Les commerçants hors Sénégal (Côte d'Ivoire, Mali, Burkina Faso, Bénin, Togo, Niger, Guinée-Bissau — tous en FCFA) étaient bloqués par une validation téléphone 100 % sénégalaise ;
  3. L'équipe Jokko avait besoin de savoir quels **secteurs** et quels **pays** s'inscrivent le plus pour orienter le marketing et la roadmap.
* **Objectif de la feature :**
  * Personnaliser automatiquement chaque nouvelle boutique selon son **secteur d'activité** (10 profils `ShopBusinessType` → catégories pré-créées + modèle de facture A4 par défaut) ;
  * Permettre une inscription et une gestion téléphonique fluide dans toute la **zone UEMOA** (Sénégal `+221` par défaut + 7 autres pays UEMOA + option *Autre pays*) ;
  * Exposer la répartition par **pays** et par **secteur** dans le tableau de bord et la liste des boutiques du Super Admin.
* **Hors périmètre (V1 — pistes V2) :**
  * Pas de multi-devises (tout reste en `FCFA` / XOF ; une extension hors UEMOA/CEMAC exigerait un champ `Shop.currency` en V2).
  * Pas de traduction multilingue (interface 100 % français ; pertinent en V2 pour le Ghana/Nigeria/Guinée-Bissau lusophone).

---

## 2. Accès, Rôles & Forfaits
* **Côté Commerçant :** `Register` public ; `Settings` modifiable uniquement par `ADMIN`. Disponible sur **tous les forfaits**.
* **Côté Super Admin :** Accessible uniquement aux comptes `SuperAdmin` authentifiés (`/admin/*`).

---

## 3. Règles métier (invariantes)
* **Règle 1 (Onboarding transactionnel) :** À la création d'une boutique (inscription principale ou création d'une boutique secondaire), `businessType` et `countryCode` sont normalisés (`GENERAL_STORE` et `SN` par défaut), `invoiceTemplate` est initialisé selon le secteur, et les catégories par défaut du secteur sont créées dans la même transaction Prisma.
* **Règle 2 (Téléphone international UEMOA) :** Le composant `PhoneInput` stocke et envoie toujours le numéro avec son indicatif (`+221 77...`, `+225 07...`, etc.) et valide la longueur attendue pour le pays choisi (`validatePhoneForCountry`). Le backend valide le format international (`8` à `15` chiffres).
* **Règle 3 (Synchronisation Pays ↔ Téléphone ↔ Régions) :** À l'inscription, changer le pays met à jour la liste des régions/villes ET l'indicatif du champ téléphone (et réciproquement).
* **Règle 4 (Identifiant fiscal UEMOA) :** Le champ `Shop.ninea` est libellé **« NINEA / IFU / NIF »** côté UI et accepte 5 à 30 caractères alphanumériques (couvrant Sénégal, CI, Mali, Burkina, Bénin, Togo, Niger).
* **Règle 5 (Conformité RGPD / Suppression différée) :** La demande de suppression d'une boutique par son admin applique un délai de grâce de 30 jours (`PENDING_DELETION`), annulable par le Super Admin ; la purge définitive conserve les paiements d'abonnement pour obligation comptable.

---

## 4. Flux principal (Happy Path)
1. Sur `/register`, le commerçant choisit son **Type de boutique** (ex. *Quincaillerie / Matériaux*), son **Pays** (ex. *Côte d'Ivoire*), sa **Région / Ville** (*Abidjan*) et saisit son numéro via `PhoneInput` (`+225 ...`).
2. `POST /api/v1/shop` crée la boutique avec `businessType = HARDWARE`, `countryCode = "CI"`, `invoiceTemplate = "COMPACT"`, et les catégories *Outillage, Plomberie, Électricité, Peinture, Matériaux, Quincaillerie*.
3. Côté Super Admin (`/admin/dashboard`), les graphiques **« Inscriptions par pays »** et **« Répartition par secteur d'activité »** s'actualisent immédiatement ; un clic sur un pays ou un secteur ouvre `/admin/shops` déjà filtré (`?countryCode=CI` ou `?businessType=HARDWARE`).

---

## 5. Cas limites & Gestion d'erreurs (Edge Cases)
| Situation | Comportement attendu |
| :--- | :--- |
| Boutiques créées avant l'ajout de `businessType` / `countryCode` | Valeurs par défaut sûres en base (`GENERAL_STORE`, `SN`), zéro erreur d'affichage |
| Utilisateur collant `+225 07 12 34 56 78` dans `PhoneInput` | Auto-détection du pays `CI` sans dupliquer `+225` |
| Pays « Autre pays » (`OTHER`) choisi à l'inscription | Le sélecteur de région devient un champ texte libre et `PhoneInput` accepte tout format `+indicatif` (8–15 chiffres) |
| Changement de secteur ultérieur dans `Settings` | Met à jour `Shop.businessType` sans toucher aux catégories existantes du commerçant |

---

## 6. Impacts techniques (Tech Spec)
* **Modèles Prisma :** `enum ShopBusinessType` (10 valeurs), `Shop.businessType` (indexé), `Shop.countryCode` (indexé, défaut `"SN"`).
* **Endpoints API :**
  * `POST /api/v1/shop`, `POST /api/v1/shop/create-second-shop`, `PUT /api/v1/shop/settings`
  * `GET /api/v1/super-admin/stats` (`shopsByBusinessType`, `shopsByCountry`), `GET /api/v1/super-admin/shops?businessType=&countryCode=`, `GET /api/v1/super-admin/shops/:id`
* **Tests :** `business-type.test.ts` (back) + `uemoaCountries.test.ts` (front).

---

## 7. Critères d'acceptation & Pistes V2 (dans 6 mois)
- [x] Inscription fonctionnelle pour les 8 pays UEMOA + international.
- [x] Pré-création automatique des catégories par secteur.
- [x] Filtres et statistiques pays & secteurs opérationnels en Super Admin.
- **Pistes V2 à évaluer plus tard :** Benchmarks anonymisés par secteur (ex. marge moyenne d'une quincaillerie vs supérette), champ `currency` pour expansion hors zone FCFA, campagnes d'onboarding e-mail personnalisées par secteur.
