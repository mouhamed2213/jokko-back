---
type: spec
projet: jokko-business
feature: Abonnements, Forfaits & Multi-boutiques
statut: En production
version: "1.0"
derniere_maj: "2026-12-10"
---

# Feature : Abonnements, Forfaits, Quotas & Multi-boutiques

**Statut :** En production  
**Version :** 1.0  
**Dernière mise à jour :** 2026-12-10  
**Modules concernés :** Backend (`src/modules/subscriptions/`, `src/modules/shops/`, `src/helpers/billing-cycle.ts`) | Frontend (`src/hooks/useSubscription.ts`, `src/data/plans.ts`, `src/features/shops/components/SubscriptionPlanCard.tsx`, `src/components/Sidebar.tsx`) | DB (`Plan`, `Feature`, `PlanFeature`, `Subscription`, `Payment`, `UsageCounter`, `ShopOwner`)

---

## 1. Objectif & Problème résolu (PRD)
* **Problème utilisateur :** Les commerçants ont des tailles très différentes (d'une petite boutique solo à un réseau de 5 points de vente). Il faut une grille simple en FCFA, sans carte bancaire obligatoire (paiement Wave / Orange Money), et une gestion multi-boutiques fluide sous un seul abonnement.
* **Objectif de la feature :** Faire respecter automatiquement les limites et fonctionnalités de chaque forfait (`FREE`, `BASIC`, `PRO`, `PREMIUM`) côté serveur comme côté interface, gérer les essais gratuits et périodes de grâce, et permettre au propriétaire de créer et basculer entre ses boutiques en toute sécurité.
* **Hors périmètre (V1 — pistes V2) :**
  * Pas de prélèvement automatique récurrent par carte ou API Wave/OM (les paiements d'abonnement sont enregistrés puis confirmés manuellement par le Super Admin après vérification réelle de réception).
  * Pas de transfert de stock inter-boutiques en 1 clic (piste V2 forte pour le forfait Signature).

---

## 2. Grille officielle des forfaits (Source de vérité)

| Ressource / Feature | Gratuit (`FREE`) | Starter (`BASIC`) | Pro (`PRO`) | Signature (`PREMIUM`) |
| :--- | :---: | :---: | :---: | :---: |
| Tarif mensuel / annuel (10 mois) | `0 FCFA` | `6 500` / `65 000` | `14 000` / `140 000` | `22 000` / `220 000` |
| Produits | 20 | Illimités | Illimités | Illimités |
| Ventes / mois | 10 | Illimitées | Illimitées | Illimitées |
| Clients & Relance WhatsApp | Illimités | Illimités | Illimités | Illimités |
| Fournisseurs | 5 | Illimités | Illimités | Illimités |
| Utilisateurs | 1 | 3 | 5 | Illimités |
| Boutiques | 1 | 1 | 2 | 5 |
| Scan code-barres + Liste réappro. A4 + PWA | ✅ | ✅ | ✅ | ✅ |
| Factures A4 marque blanche (4 modèles) | — | ✅ | ✅ | ✅ |
| Cachet numérique + Proformas + Commandes groupées + Rapport clôture e-mail | — | — | ✅ | ✅ |
| Analytics consolidés multi-boutiques & bénéfices détaillés | — | — | — | ✅ |

---

## 3. Règles métier (invariantes)
* **Règle 1 (Backend = autorité absolue) :** Toute limite de quota ou restriction de feature est vérifiée côté backend (`PlanChecker`, `assertProformaAccess`, `assertPurchaseOrderAccess`, etc.). Le frontend masque/verrouille uniquement pour l'UX.
* **Règle 2 (Cycle de vie & Période de grâce) :** Un abonnement expiré entre d'abord en `GRACE_PERIOD` pendant `gracePeriodDays` jours (configurable par le Super Admin, défaut 5 jours) durant lesquels les fonctionnalités restent actives avec alerte visible ; passé ce délai, le statut bascule en `EXPIRED` (repli sur les limites `FREE`).
* **Règle 3 (Héritage multi-boutiques) :** L'abonnement est rattaché à la boutique `PRIMARY`. Les boutiques `SECONDARY` héritent automatiquement du plan et du statut de la boutique principale ; tout changement de forfait s'effectue uniquement sur la boutique principale.
* **Règle 4 (Changement de boutique sécurisé) :** Basculer vers une autre boutique (`POST /api/v1/shop/switch`) exige la re-saisie du mot de passe propriétaire, réémet un cookie de session pour la nouvelle boutique et invalide le cache d'abonnement front.
* **Règle 5 (Tarif annuel = 10 mois) :** 2 mois offerts (`annualPrice = monthlyPrice * 10`).

---

## 4. Flux principal (Happy Path)
1. À l'inscription, une boutique `PRIMARY` reçoit `FREE` (`ACTIVE`) ou un essai `TRIAL` (15 jours) si une offre payante est choisie.
2. À chaque action sensible (créer vente, produit, boutique, proforma, commande), le backend appelle `PlanChecker.plan(shopId, userId)`.
3. Lors d'un renouvellement ou upgrade, le Super Admin crée la demande de paiement (`PENDING`) puis la confirme (`SUCCESS`) après réception Wave/OM → la `Subscription` passe en `ACTIVE` et `endDate` est prolongée (+1 mois ou +12 mois).

---

## 5. Cas limites & Gestion d'erreurs (Edge Cases)
| Situation | Comportement attendu |
| :--- | :--- |
| Boutique principale archivée par le Super Admin | Les boutiques secondaires deviennent également inaccessibles |
| Création d'une 2e boutique pendant une période `TRIAL` | Bloquée (nécessite un abonnement payant actif) |
| Abonnement en `GRACE_PERIOD` | Accès maintenu + bandeau d'avertissement indiquant les jours restants |
| Changement de quota sur un plan (ex. `maxSuppliers`) | Toujours mettre à jour `seed-db.ts`, créer une migration SQL `UPDATE "plans"`, et synchroniser `plans.ts` + `PricingPage.tsx` + `SubscriptionPlanCard.tsx` |

---

## 6. Impacts techniques (Tech Spec)
* **Modèles Prisma :** `Plan`, `Feature`, `PlanFeature`, `Subscription`, `Payment`, `UsageCounter`, `ShopOwner`, `PlatformSetting`.
* **Services clés :** `PlanChecker`, `SubscriptionLifecycleService`, `SubscriptionManagementService`.
* **Endpoints API :** `GET /api/v1/subscription`, `POST /api/v1/shop/create-second-shop`, `POST /api/v1/shop/switch`, endpoints Super Admin `/api/v1/super-admin/subscription*`.

---

## 7. Critères d'acceptation & Pistes V2 (dans 6 mois)
- [x] Alignement complet entre `seed-db.ts`, migrations SQL, `plans.ts`, `PricingPage.tsx` et `SubscriptionPlanCard.tsx`.
- [x] Tests unitaires `billing-cycle.test.ts` et `subscription-lifecycle.test.ts` verts.
- **Pistes V2 à évaluer plus tard :** Paiement d'abonnement automatisé via agrégateur (PayDunya / Wave Business / NabooPay) avec webhook sécurisé, transfert de stock inter-boutiques sur le plan Signature.
