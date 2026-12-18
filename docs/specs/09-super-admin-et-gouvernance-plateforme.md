---
type: spec
projet: jokko-business
feature: Super Admin & Gouvernance Plateforme
statut: En production
version: "1.2"
derniere_maj: "2026-12-18"
---

# Feature : Super Admin & Gouvernance de la Plateforme

**Statut :** En production  
**Version :** 1.2  
**Dernière mise à jour :** 2026-12-18  
**Modules concernés :** Backend (`src/modules/super-admin/`, `src/modules/super-admin/services/saas-analytics.service.ts`, `src/modules/super-admin/services/saas-analytics.helpers.ts`, `src/modules/shops/shop-deletion.service.ts`, `src/helpers/audit-logger.ts`) | Frontend (`src/pages/superAdmin/`, `src/features/super-admin/`, `src/features/super-admin/components/SaasAnalyticsSection.tsx`, `src/layouts/SuperAdminLayout.tsx`) | DB (`SuperAdmin`, `AuditLog`, `PlatformSetting`, `Payment`, `Subscription`, `Shop`, `Sale`, `Product`, `CashRegister`, `User`)

---

## 1. Objectif & Problème résolu (PRD)
* **Problème utilisateur :** L'opérateur de Jokko Business a besoin d'un back-office isolé pour piloter la croissance SaaS (MRR, ARR, trésorerie encaissée, conversion essai → payant, relance des essais J-3, activation/rétention 7j, tendance 6 mois, GMV plateforme, répartition par pays/secteur/formule), activer les abonnements payés par Wave / Orange Money, accompagner les boutiques en difficulté (prolongation, période de grâce) et gérer les opérations sensibles (archivage, purge RGPD, mode maintenance) avec une traçabilité totale.
* **Objectif de la feature :** Fournir un espace `/admin/*` complètement cloisonné des comptes commerçants, où chaque action sensible est protégée, confirmée et journalisée dans `AuditLog`.
* **Hors périmètre (V1 — pistes V2) :**
  * Pas d'impersonation (se connecter « en tant que » un commerçant sans son mot de passe — à concevoir avec consentement explicite et audit strict si besoin en V2).
  * Pas de rôles granulaires côté Super Admin (ex. *Support lecture seule* vs *Super Admin complet*).
  * Pas d'export comptable automatisé des revenus SaaS (CSV/PDF des paiements d'abonnements).

---

## 2. Accès, Rôles & Cloisonnement
* **Authentification séparée :** Les comptes `SuperAdmin` ont leur propre table, leur propre endpoint (`/api/v1/auth/super-admin/login`), leur propre cookie de session et leur propre client axios (`adminApi`) sur `/admin/*`. Un utilisateur commerçant (`ADMIN`/`EMPLOYEE`) ne peut jamais accéder aux routes `/api/v1/super-admin/*` (`401`/`403`).
* **Invitations Super Admin :** Un Super Admin actif peut inviter un autre Super Admin par e-mail (`POST /super-admin/admins/invitations`) ; l'invité active son compte via un token à usage unique (`/accept-super-admin-invitation`).

---

## 3. Règles métier (invariantes)
* **Règle 1 (Validation manuelle des paiements) :** Un changement vers un plan payant crée d'abord un `Payment` en statut `PENDING`. Le forfait n'est réellement activé qu'après confirmation explicite (`PATCH /super-admin/subscription/payments/:id/confirm`), garantissant qu'aucun abonnement payant n'est activé sans réception réelle des fonds (Wave / Orange Money / virement).
* **Règle 2 (Archivage non destructif) :** Archiver une boutique (`ARCHIVED`) bloque la connexion de tous ses utilisateurs sans supprimer aucune donnée. Si c'est une boutique `PRIMARY`, ses boutiques `SECONDARY` deviennent également inaccessibles jusqu'à restauration (`restore`).
* **Règle 3 (Suppression différée & Purge RGPD) :**
  * Une demande de suppression place la boutique en `PENDING_DELETION` avec un délai de grâce de **30 jours** (`deletionScheduledAt`). Le Super Admin peut l'annuler (`cancel-deletion`) à tout moment pendant ces 30 jours.
  * La purge définitive (`DELETE /super-admin/shops/:id/purge`) exige la **saisie exacte du nom de la boutique** en confirmation, supprime les données métier (produits, ventes, clients, utilisateurs), mais **conserve les enregistrements `Payment`** (obligation légale/comptable de traçabilité des revenus SaaS).
* **Règle 4 (Période de grâce globale) :** Configurable dans `/admin/settings/grace-period` via `PlatformSetting` (défaut `5` jours). S'applique immédiatement à l'évaluation du cycle de vie des abonnements expirés.
* **Règle 5 (Mode Maintenance global) :** Activé via `PATCH /api/v1/maintenance`. Bloque les endpoints commerçants avec HTTP `503` et un message personnalisé, tout en laissant `/admin/*` et `/maintenance/status` accessibles au Super Admin.
* **Règle 6 (Audit systématique) :** Chaque action sensible (confirmation/annulation de paiement, changement de plan, archivage, restauration, purge, maintenance) écrit une ligne horodatée dans `AuditLog` (`actorId`, `actorName`, `action`, `targetType`, `targetId`, `details`).
* **Règle 7 (Périmètre des Analytics SaaS Super Admin — v1.1) :**
  * **Boutiques principales uniquement** (`primaryShopId: null`, dernier abonnement par boutique via `LATEST_SUBSCRIPTION_ORDER` + statut vivant issu de `SubscriptionLifecycleService`) pour le taux de conversion `Essai → Payant`, la liste des essais expirant sous **J-3**, l'entonnoir d'activation (*Inscrites → ≥ 1 produit → ≥ 1 vente*), les boutiques actives sur **7 jours** (≥ 1 vente non annulée ou ≥ 1 caisse ouverte, y compris via leurs boutiques secondaires agrégées sur la boutique principale) et les boutiques dormantes (`status = ACTIVE`, inscrites depuis plus de 3 jours avec 0 vente).
  * **Essais expirant bientôt (J-3) :** Seuls les essais en statut vivant `TRIAL` dont `endDate` est compris entre `now` et `now + 3 jours` sont listés (triés par urgence, plafonnés à 10 dans le détail mais comptés exhaustivement dans `expiringSoonCount`), avec lien WhatsApp 1 clic pré-rempli adapté selon que le commerçant a déjà vendu ou non.
  * **Trésorerie & Facturation :** Seuls les `Payment` en statut `SUCCESS` de type `SUBSCRIPTION` ou `RENEWAL` sont comptabilisés dans l'encaissement mensuel, la comparaison M/M-1, la répartition par moyen (`WAVE`, `ORANGE_MONEY`, `OTHER`) et la courbe sur 6 mois. `ARR = MRR × 12`. La répartition `MONTHLY` / `ANNUAL` porte uniquement sur les abonnements payants actuellement `ACTIVE`.
  * **Activité plateforme (GMV & Utilisateurs actifs réels — v1.2) :** Agrège **toutes** les boutiques (principales + secondaires) en excluant strictement les ventes `CANCELLED`. La présence réelle des utilisateurs (`onlineNowUsersCount` < 5 min, `dauUsersCount` 24h, `wauUsersCount` 7j, `mauUsersCount` 30j) combine un suivi mémoire dans `auth.middleware.ts` et le champ indexé `User.lastActiveAt` persisté en asynchrone avec limitation (*throttle*) à **1 écriture toutes les 5 min max par utilisateur** (non bloquant).

---

## 4. Flux principal (Happy Path)
1. Le Super Admin se connecte sur `/admin/login` et arrive sur `/admin/dashboard` : MRR, ARPU moyen, actions *« À traiter »* (paiements en attente, période de grâce, expirés), **5 cartes Analytics SaaS** (*Activité globale GMV*, *Essais expirant J-3 & Conversion avec relance WhatsApp*, *Activation & Boutiques actives 7j*, *Trésorerie encaissée & Mensuel/Annuel*, *Évolution sur 6 mois*), puis répartitions par **formule**, **pays** et **secteur d'activité**.
2. Il clique sur un pays/secteur ou ouvre `/admin/shops` pour filtrer les boutiques (`q`, `countryCode`, `businessType`, `status`, `plan`).
3. Sur `/admin/shops/:id`, il consulte l'activité (CA, produits, équipe, historique paiements, `AuditLog`), change ou prolonge l'abonnement, confirme un paiement Wave/OM ou gère l'archivage/suppression.
4. Sur `/admin/owners`, il a une vue réseau par propriétaire (toutes les boutiques primaires + secondaires d'un même commerçant).

---

## 5. Cas limites & Gestion d'erreurs (Edge Cases)
| Situation | Comportement attendu |
| :--- | :--- |
| Changement de plan tenté sur une boutique `SECONDARY` | Bouton désactivé + rejet backend : le forfait est hérité de la boutique `PRIMARY` |
| Purge définitive avec mauvais nom de confirmation | Rejet `400`, aucune donnée supprimée |
| Auto-désactivation du dernier Super Admin actif | Empêchée pour éviter un verrouillage total du back-office |
| Mode maintenance activé par erreur | Le Super Admin reste connecté et peut désactiver la maintenance immédiatement via `/admin/settings/maintenance` |
| Base neuve / 0 paiement / 0 boutique | Toutes les divisions protègent contre `0` (taux à `0 %`, variations `null` affichées `—`, 6 mois continus à `0`) |
| Boutique multi-sites vendant via une boutique `SECONDARY` | Son activité produits/ventes/caisse remonte sur sa boutique `PRIMARY` dans l'entonnoir d'activation et l'activité 7j (pas de faux « dormant ») |
| Numéro de téléphone sans indicatif lors de la relance WhatsApp J-3 | Normalisé automatiquement avec l'indicatif du pays (`countryCode`, défaut `+221`) |

---

## 6. Impacts techniques (Tech Spec)
* **Modèles Prisma :** `SuperAdmin`, `AuditLog`, `PlatformSetting`, `AuthToken` (`SUPER_ADMIN_INVITATION`), `Shop`, `Subscription`, `Payment`.
* **Endpoints API :**
  * `GET /api/v1/super-admin/stats`, `GET /api/v1/super-admin/analytics`, `GET /api/v1/super-admin/subscriptions/overview`
  * `GET /api/v1/super-admin/shops`, `GET /api/v1/super-admin/shops/:id`, `PATCH /.../archive|restore|cancel-deletion`, `DELETE /.../purge`
  * `POST /api/v1/super-admin/subscription`, `PATCH /.../payments/:id/confirm|cancel`, `PATCH /.../extend`
  * `GET /api/v1/super-admin/owners`, `GET /api/v1/super-admin/admins`, `POST /api/v1/super-admin/admins/invitations`
  * `GET /api/v1/maintenance/status`, `PATCH /api/v1/maintenance`
* **Tests :** `src/modules/super-admin/services/saas-analytics.helpers.test.ts`, `src/helpers/user-activity.test.ts` (back) + `src/features/super-admin/utils/saasAnalyticsHelpers.test.ts` (front).

---

## 7. Critères d'acceptation & Pistes V2 (dans 6 mois)
- [x] Isolation complète session commerçant vs session Super Admin.
- [x] Statistiques MRR, ARPU, pays, secteurs et formules alignées avec la base réelle.
- [x] 5 cartes Analytics SaaS opérationnelles (`GET /api/v1/super-admin/analytics`), responsive mobile/tablette/desktop et couvertes par tests unitaires.
- [x] Purge définitive protégée par confirmation nominative + conservation des paiements.
- **Pistes V2 à évaluer plus tard :** Rôle *Support* (lecture seule sans droit de purge/paiement), export comptable mensuel des encaissements d'abonnements, alertes automatiques au Super Admin lors d'une nouvelle demande d'upgrade.
