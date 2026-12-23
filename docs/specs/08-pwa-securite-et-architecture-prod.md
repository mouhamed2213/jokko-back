---
type: spec
projet: jokko-business
feature: PWA Installable, Sécurité & Architecture Production
statut: En production
version: "1.2"
derniere_maj: "2026-12-23"
---

# Feature : PWA Installable, Sécurité & Architecture de Production

**Statut :** En production  
**Version :** 1.2  
**Dernière mise à jour :** 2026-12-23  
**Modules concernés :** Frontend (`public/sw.js`, `public/site.webmanifest`, `public/offline.html`, `public/_headers`, `src/hooks/usePwa.ts`, `src/components/PwaManager.tsx`, `src/utils/pwa.ts`, `src/utils/sentry.ts`, `src/components/AppErrorBoundary.tsx`) | Backend (`src/middlewares/error-handler.middleware.ts`, `src/config/sentry.ts`, `src/helpers/external-resilience.ts`, `src/modules/uploads/storage-provider.ts`, `src/modules/email/email.service.ts`, `src/helpers/auth-cookies.ts`) | Infra (VPS OVH + PM2 + Caddy + PostgreSQL local + Cloudflare Pages + R2 + Better Stack + Sentry + GitHub Actions CI/CD)

---

## 1. Objectif & Problème résolu (PRD)
* **Problème utilisateur :** Les commerçants utilisent Jokko Business majoritairement sur smartphone/tablette avec des connexions mobiles parfois instables. Ouvrir le navigateur et taper l'URL chaque matin crée de la friction ; de plus, une coupure réseau ou une mise en cache mal configurée sur un logiciel de caisse peut provoquer des erreurs financières graves.
* **Objectif de la feature :** Rendre Jokko Business **installable comme une vraie application native** (écran d'accueil, plein écran, raccourcis appui long Android/Desktop, guide iOS Safari), accélérer le chargement via cache des assets statiques, tout en garantissant **zéro donnée financière périmée** et une infrastructure de production sécurisée et sauvegardée.
* **Hors périmètre (V1 — pistes V2) :**
  * Pas de mode hors-ligne transactionnel (file d'attente de ventes offline en IndexedDB — volontairement exclu en V1 pour éviter les conflits de stock et doublons de caisse entre plusieurs employés).
  * Pas de notifications Push natives Web Push (V1 utilise SSE temps réel quand l'app est ouverte + e-mails + WhatsApp).
  * Pas de publication Play Store / App Store (TWA / Capacitor envisageable en V2 si forte demande).

---

## 2. Règles métier & Sécurité (invariantes)
* **Règle 1 (Jamais de cache sur `/api/*`) :** `public/sw.js` **n'intercepte jamais** les appels `/api/*`, les méthodes `POST/PUT/PATCH/DELETE` ni les flux SSE (`text/event-stream`). Les soldes de caisse, stocks et factures proviennent toujours du serveur.
* **Règle 2 (Zéro app bloquée sur une ancienne version) :** `/sw.js`, `/site.webmanifest`, `/index.html` et `/offline.html` sont servis avec `Cache-Control: public, max-age=0, must-revalidate` dans `public/_headers`. Lorsqu'un nouveau build est détecté (`waitingWorker`), `PwaManager` affiche une bannière « Nouvelle version disponible » avec mise à jour en 1 clic (`SKIP_WAITING`).
* **Règle 3 (Permission Caméra en prod) :** `public/_headers` expose `Permissions-Policy: camera=(self), microphone=(), geolocation=()` afin que le scan code-barres caméra fonctionne en production sur Cloudflare Pages.
* **Règle 4 (Sécurité Auth & Erreurs) :** Sessions par cookies `HttpOnly`, `SameSite=Lax`, `Secure` en prod ; `ErrorHandler` global masque toute trace SQL/Prisma/stack en production avec un `errorId` de corrélation.
* **Règle 5 (Stockage fichiers découplé) :** `storage-provider.ts` bascule proprement entre **Supabase Storage** (développement) et **Cloudflare R2** (production, 10 Go gratuits, 0 frais d'egress) via variables d'environnement sans changer le code métier.
* **Règle 6 (Backups 3-2-1) :** Sauvegarde quotidienne automatisée (`backup.sh` + `cron`) de PostgreSQL (`pg_dump` compressé) + `/srv/api_jokko/shared`, envoyée hors-site sur **Cloudflare R2** (`rclone`) avec **Heartbeat Better Stack** en cas d'échec.
* **Règle 7 (Résilience & Dégradation gracieuse des services externes — v1.1) :** Aucune panne d'un service tiers (**Mailtrap**, **Cloudflare R2**, **Supabase Storage**) ne doit bloquer le cœur métier (ventes, stock, caisse, factures, inscription) ni geler les requêtes HTTP :
  * **Timeouts stricts (`withTimeout`) :** `8 s` sur Mailtrap, `20 s` sur l'upload d'images (`90 s` vidéos), `8 s` sur les suppressions distantes.
  * **Coupe-circuit (`CircuitBreaker` dans `src/helpers/external-resilience.ts`) :** après `3` échecs consécutifs, le circuit s'ouvre (`60 s` e-mail, `45 s` stockage) et renvoie immédiatement une erreur propre `503 ServiceUnavailableError` (`< 1 ms`) sans accumuler de requêtes bloquées ; il se referme automatiquement dès qu'une requête sonde (`HALF_OPEN`) réussit.
  * **Dégradation gracieuse (best-effort) :** les e-mails non bloquants (clôture de caisse, vérification post-inscription, alertes sécurité) et les suppressions de fichiers distants (logos, tampons, anciens médias) sont isolés en `try/catch` afin que l'opération en base réussisse toujours même si le prestataire externe est hors ligne.
* **Règle 8 (Monitoring d'erreurs Sentry — v1.2) :** `@sentry/node` (back) et `@sentry/react` + `<AppErrorBoundary />` (front) ne s'activent qu'en **production** si le DSN est configuré (`SENTRY_DSN` / `VITE_SENTRY_DSN`), en mode *Error Monitoring* seul (`tracesSampleRate: 0`, zéro PII). Côté API, seules les erreurs inattendues `5xx` sont envoyées (avec `errorId` corrélé et sanitization `beforeSend` des cookies/tokens/mots de passe) ; jamais les erreurs métier `4xx`. Voir [docs/SENTRY_MONITORING.md](../SENTRY_MONITORING.md).

---

## 3. Flux principal (Happy Path — PWA)
1. Un commerçant connecté ouvre Jokko Business sur Chrome (Android/Desktop) ou Safari (iOS).
2. En production, `usePwa` enregistre `/sw.js` (après `load`) et capture `beforeinstallprompt`.
3. Une carte discrète en bas d'écran (fermable 7 jours) + un bouton **« Installer l'application »** dans la barre latérale permettent d'installer l'app en 1 clic (ou via guide visuel 2 étapes sur iOS Safari).
4. Une fois installée (`display-mode: standalone`), l'icône lance directement `/dashboard?source=pwa`, les boutons d'installation disparaissent, et les raccourcis appui long ouvrent directement *Ventes*, *Caisse*, *Produits* ou *Réapprovisionnements*.
5. Si le réseau coupe, un bandeau ambre prévient immédiatement en haut d'écran (ou `/offline.html` s'affiche en cas de rechargement hors-ligne et se recharge automatiquement dès le retour du réseau).

---

## 4. Cas limites & Gestion d'erreurs (Edge Cases)
| Situation | Comportement attendu |
| :--- | :--- |
| Environnement de développement (`vite dev`) | Le Service Worker n'est **pas** enregistré (`import.meta.env.PROD`) pour ne jamais casser le HMR |
| Utilisateur sur iPhone / iPad Safari | `beforeinstallprompt` n'existe pas → `PwaManager` affiche le guide 2 étapes (*Partager → Sur l'écran d'accueil*) |
| Utilisateur refuse la bannière d'installation | Cooldown de 7 jours en `localStorage` (`jokko_pwa_install_dismissed_at`), bouton toujours disponible dans la Sidebar |
| Déploiement d'une nouvelle version en prod | `sw.js` purge les anciens caches `jokko-pwa-*` à l'activation et propose le rechargement propre |
| Perte de connexion pendant une saisie | Bandeau hors-ligne visible instantanément + toast vert *« Connexion internet rétablie »* à la reconnexion |
| Mailtrap lent ou en panne (`5xx` / timeout) | Timeout à `8 s`, ouverture du coupe-circuit `60 s` après 3 échecs ; inscription, caisse, ventes et changements de mot de passe continuent sans erreur bloquante |
| Cloudflare R2 / Supabase Storage en panne | Timeout strict + coupe-circuit `45 s` + erreur `503` claire invitant à enregistrer sans fichier ; la suppression de logo/tampon en base continue en best-effort |

---

## 5. Impacts techniques (Tech Spec)
* **Fichiers PWA Front :** `public/site.webmanifest`, `public/sw.js`, `public/offline.html`, `public/_headers`, `index.html`, `src/utils/pwa.ts` (+ `pwa.test.ts`), `src/hooks/usePwa.ts`, `src/components/PwaManager.tsx`.
* **Infrastructure Prod :**
  * Backend : VPS OVH (Ubuntu, SSH durci par clé uniquement + `fail2ban` + `unattended-upgrades`), Node.js + PM2 (`jokko-api`) + Caddy HTTPS (`api.jokko-business.com`), `deploy.sh` avec lock `flock` et rollback automatique sur healthcheck.
  * Frontend : Cloudflare Pages (`jokko-business.com`).
  * Base de données : PostgreSQL (Supabase), fichiers : Cloudflare R2, monitoring & heartbeats : Better Stack.

---

## 6. Critères d'acceptation & Pistes V2 (dans 6 mois)
- [x] Manifeste complet avec raccourcis, Service Worker sans cache API, page `offline.html` et `camera=(self)` vérifiés dans `dist/`.
- [x] Tests unitaires `pwa.test.ts` / `sentry.test.ts` (front) et `storage-provider.test.ts` / `error-handler.middleware.test.ts` / `external-resilience.test.ts` / `sentry.test.ts` (back) verts.
- **Pistes V2 à évaluer plus tard (quand le trafic/nombre de boutiques grandit) :**
  * Notifications Web Push natives (alertes rupture stock / écart de caisse).
  * Passage PM2 en mode cluster ou migration PostgreSQL dédiée si dépassement des limites free-tier Supabase.
  * Empaquetage Play Store (TWA / Bubblewrap) si les commerçants réclament de télécharger Jokko depuis le Play Store.
