---
type: spec
projet: jokko-business
feature: Clients, Créances & Relance WhatsApp
statut: En production
version: "1.0"
derniere_maj: "2026-12-10"
---

# Feature : Clients, Suivi des créances & Relance WhatsApp en 1 clic

**Statut :** En production  
**Version :** 1.0  
**Dernière mise à jour :** 2026-12-10  
**Modules concernés :** Backend (`src/modules/clients/`) | Frontend (`src/pages/Clients.tsx`, `src/pages/Invoices.tsx`, `src/utils/debtReminder.ts`) | DB (`Client`, `Sale`)

---

## 1. Objectif & Problème résolu (PRD)
* **Problème utilisateur :** En commerce de proximité, une part importante du chiffre d'affaires part à crédit (carnet de dettes). Les commerçants oublient de relancer les mauvais payeurs ou ne savent plus exactement qui doit combien et depuis quand.
* **Objectif de la feature :** Centraliser le solde exact de chaque client (total acheté, payé, reste dû) et permettre de **relancer un impayé en 1 clic sur WhatsApp** avec un message poli, précis et tracé.
* **Hors périmètre (V1 — pistes V2) :**
  * Pas d'envoi automatique par API WhatsApp Business Cloud (coût par message Meta + approbation template requise ; le lien `wa.me` est 100 % gratuit et maîtrisé par le commerçant).
  * Pas de plafond de crédit bloquant automatiquement une vente au-delà d'un seuil par client.
  * Pas de programme de fidélité / points clients.

---

## 2. Accès, Rôles & Forfaits
* **Rôles autorisés :** `ADMIN` et `EMPLOYEE` créent/consultent les clients et envoient des relances WhatsApp ; seul `ADMIN` supprime un client.
* **Forfaits concernés :** **Tous les forfaits** (`FREE`, `BASIC`, `PRO`, `PREMIUM`), clients **illimités** dès le forfait Gratuit.

---

## 3. Règles métier (invariantes)
* **Règle 1 (Calcul du reste dû) :** La créance d'un client est toujours la somme des `remaining` de ses ventes actives (`status` in `["UNPAID", "PARTIAL"]`, hors `CANCELLED`).
* **Règle 2 (Traçabilité des relances) :** Chaque clic sur *Relancer sur WhatsApp* appelle `POST /api/v1/clients/:id/remind`, qui met à jour `Client.lastRemindedAt = now()` et incrémente `Client.reminderCount`.
* **Règle 3 (Format téléphone UEMOA) :** Les numéros saisis via `PhoneInput` sont stockés au format international (`+221...`, `+225...`, etc.). Si un ancien numéro local sénégalais à 9 chiffres est présent, `buildDebtReminderWhatsAppUrl` ajoute automatiquement `221`. Si le numéro est absent, l'URL s'ouvre en `https://wa.me/?text=...` pour choisir le contact manuellement.
* **Règle 4 (Contenu du message) :** Le message inclut le nom du client, le nom de la boutique, le montant total restant dû, la référence des factures impayées et le numéro de la boutique pour un règlement Wave / Orange Money.

---

## 4. Flux principal (Happy Path)
1. Le commerçant ouvre `/clients` (ou `/invoices`) et repère un client ayant un solde `Reste dû > 0`.
2. Il clique sur **Relancer** (bouton WhatsApp vert).
3. Le frontend enregistre la relance via `POST /api/v1/clients/:id/remind` (non bloquant) et ouvre WhatsApp (`wa.me`) avec le message prêt à envoyer.
4. L'interface affiche immédiatement le badge mis à jour (ex. *« Relancé aujourd'hui (2) »*).
5. Lorsque le client paie, le commerçant enregistre le règlement depuis `/invoices` (`POST /api/v1/sales/:id/pay`) → la caisse est créditée et la créance diminue automatiquement.

---

## 5. Cas limites & Gestion d'erreurs (Edge Cases)
| Situation | Comportement attendu |
| :--- | :--- |
| Client sans numéro de téléphone enregistré | Ouvre `wa.me/?text=...` (choix du destinataire dans WhatsApp) sans planter |
| Client déjà à jour (`remaining = 0`) | Le bouton de relance n'apparaît pas |
| Échec réseau de `POST /clients/:id/remind` | N'empêche pas l'ouverture de WhatsApp (le recouvrement passe avant le compteur) |
| Numéro hors Sénégal (Côte d'Ivoire `+225`, Mali `+223`...) | Conservé tel quel sans préfixer `221` |

---

## 6. Impacts techniques (Tech Spec)
* **Modèles Prisma :** `Client` (`lastRemindedAt`, `reminderCount`), `Sale` (`clientId`, `remaining`, `status`).
* **Endpoints API :** `GET/POST /api/v1/clients`, `GET/PUT/DELETE /api/v1/clients/:id`, `POST /api/v1/clients/:id/remind`.
* **Utilitaires Front :** `src/utils/debtReminder.ts` (+ `debtReminder.test.ts` — 5 tests).

---

## 7. Critères d'acceptation & Pistes V2 (dans 6 mois)
- [x] Relance 1 clic disponible dans `/clients` et `/invoices` avec persistance `lastRemindedAt` / `reminderCount`.
- [x] Compatible avec tous les indicatifs UEMOA grâce à `PhoneInput`.
- **Pistes V2 à évaluer plus tard :** Limite de crédit autorisée par client (alerte au caissier), échéancier / date de promesse de paiement, relances automatisées programmées (WhatsApp API Cloud sur plan Signature).
