---
type: spec
projet: jokko-business
feature: Analytics, Bénéfices & Sécurité des comptes
statut: En production
version: "1.0"
derniere_maj: "2026-12-10"
---

# Feature : Analytics, Calcul des Bénéfices & Sécurité des Comptes

**Statut :** En production  
**Version :** 1.0  
**Dernière mise à jour :** 2026-12-10  
**Modules concernés :** Backend (`src/modules/analytics/`, `src/helpers/profit-metrics.ts`, `src/modules/auth/`, `src/helpers/legal-compliance.ts`) | Frontend (`src/pages/Analytics.tsx`, `src/pages/AccountSecurity.tsx`, `src/contexts/AuthContext.tsx`) | DB (`Sale`, `SaleItem`, `CashTransaction`, `User`, `AuthToken`)

---

## 1. Objectif & Problème résolu (PRD)
* **Problème utilisateur :**
  1. Beaucoup de commerçants confondent **chiffre d'affaires** et **bénéfice réel** (ils ne soustraient pas le coût d'achat des marchandises ni les dépenses de caisse).
  2. Les comptes propriétaires doivent être protégés contre la prise de contrôle (mot de passe oublié, changement d'e-mail, vérification d'identité, acceptation légale des CGU).
* **Objectif de la feature :**
  * Fournir des indicateurs fiables (CA, bénéfice brut, taux de marge, bénéfice net après dépenses, top produits, vue consolidée multi-boutiques) strictement filtrés par rôle et par forfait ;
  * Sécuriser tout le cycle de vie d'un compte utilisateur (vérification e-mail, mot de passe oublié, changement d'e-mail avec confirmation, acceptation CGU versionnée).
* **Hors périmètre (V1 — pistes V2) :**
  * Pas de double authentification (2FA / TOTP / SMS OTP).
  * Pas de comptabilité générale en partie double (plan comptable SYSCOHADA / bilan fiscal).

---

## 2. Accès, Rôles & Forfaits
* **Rôles Analytics :**
  * `EMPLOYEE` : bloqué (`403`) sur les endpoints sensibles de rentabilité (`/analytics/profit`) et vue multi-boutiques (`/analytics/overview/multi-store`).
  * `ADMIN` : accès complet selon le forfait.
* **Forfaits Analytics :**
  * `FREE` / `BASIC` : tableau de bord de base et statistiques simples.
  * `PRO` : **Analytics & rapports avancés** (tendances, insights, performance fournisseurs).
  * `PREMIUM` (Signature) : **Analyse détaillée des bénéfices** (par produit, catégorie et facture) + **Vue consolidée multi-boutiques**.

---

## 3. Règles métier (invariantes)
* **Règle 1 (Formule officielle des bénéfices — `computeProfitMetrics`) :**
  * `grossProfit = revenue - costOfGoodsSold` (basé sur le prix d'achat unitaire des articles vendus, hors ventes `CANCELLED`).
  * `marginRate = revenue > 0 ? (grossProfit / revenue) * 100 : null` (jamais de division par zéro).
  * `netProfit = grossProfit - operatingExpenses` (dépenses enregistrées en sortie de caisse hors approvisionnements).
* **Règle 2 (Gating strict côté API) :** `GET /api/v1/analytics/profit` et `GET /api/v1/analytics/overview/multi-store` vérifient à la fois `role === "ADMIN"` ET le plan `PREMIUM` (tests d'intégration HTTP dédiés dans `app.integration.test.ts`).
* **Règle 3 (Tokens à usage unique et expiration) :** Tous les tokens (`EMAIL_VERIFICATION`, `PASSWORD_RESET`, `EMAIL_CHANGE`, `SUPER_ADMIN_INVITATION`) sont stockés **hashés** (`tokenHash`) dans `AuthToken`, avec date d'expiration (`expiresAt`) et marquage `consumedAt` dès utilisation (impossible de rejouer un lien).
* **Règle 4 (Changement d'e-mail sécurisé) :** Changer son adresse e-mail exige la saisie du mot de passe actuel (`currentPassword`) + confirmation via un lien envoyé à la nouvelle adresse avant toute modification effective en base.
* **Règle 5 (Conformité CGU versionnée) :** `termsAcceptedAt` et `termsVersion` sont enregistrés sur `User` à l'inscription (`assertTermsAccepted` exige le booléen strict `true`). Si `CURRENT_TERMS_VERSION` évolue, l'utilisateur est invité à ré-accepter via `POST /api/v1/auth/accept-terms`.

---

## 4. Flux principal (Happy Path)
1. **Analytics :** L'`ADMIN` ouvre `/analytics`, choisit une période (7j, 30j, mois, personnalisé) et consulte l'évolution du CA, des marges, des top produits et (en Signature) des bénéfices nets et de la vue consolidée multi-boutiques.
2. **Sécurité du compte :** Dans `/account/security`, l'utilisateur vérifie son statut d'e-mail, peut renvoyer un e-mail de vérification, changer son mot de passe (`POST /auth/password/change`) ou demander un changement d'e-mail (`POST /auth/email/change/request` → clic sur le lien → `POST /auth/email/change/confirm`).

---

## 5. Cas limites & Gestion d'erreurs (Edge Cases)
| Situation | Comportement attendu |
| :--- | :--- |
| Chiffre d'affaires = `0` sur la période | `marginRate = null` (affiché `—`), aucune erreur `NaN` / `Infinity` |
| `EMPLOYEE` appelle `GET /api/v1/analytics/profit` | `403 Forbidden` vérifié en test d'intégration |
| `ADMIN` en plan `PRO` appelle `GET /api/v1/analytics/profit` | `403 Forbidden` (« Disponible à partir du plan Signature ») |
| Lien de reset mot de passe expiré ou déjà utilisé | Erreur `400` explicite, lien inutilisable une seconde fois |
| Requête `forgot-password` sur un e-mail inexistant | Réponse générique `200` pour ne pas révéler quels e-mails existent en base (anti-énumération) |

---

## 6. Impacts techniques (Tech Spec)
* **Modèles Prisma :** `User` (`emailVerifiedAt`, `termsAcceptedAt`, `termsVersion`), `AuthToken` (`tokenHash`, `type`, `expiresAt`, `consumedAt`), `Sale`, `SaleItem`, `CashTransaction`.
* **Endpoints API :**
  * `GET /api/v1/analytics/*` (`/profit`, `/overview/multi-store`, etc.)
  * `POST /api/v1/auth/login|logout|forgot-password|password/reset|password/change|email/verify|email/verification/resend|email/change/request|email/change/confirm|accept-terms`
* **Tests :** `profit-metrics.test.ts`, `legal-compliance.test.ts`, `auth-cookies.test.ts`, `app.integration.test.ts` (back) + `analytics.test.ts`, `auth.test.ts` (front).

---

## 7. Critères d'acceptation & Pistes V2 (dans 6 mois)
- [x] Bénéfices bruts/nets testés sans dérive d'arrondi ni division par zéro.
- [x] Gating rôles + forfaits prouvé par tests d'intégration HTTP.
- [x] Tous les tokens sensibles hashés, expirables et à usage unique.
- **Pistes V2 à évaluer plus tard :** Authentification à deux facteurs (2FA par application / e-mail) pour les comptes propriétaires multi-boutiques et Super Admins, export comptable mensuel synthétique (journal des ventes & dépenses).
