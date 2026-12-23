# Monitoring des erreurs en production — Sentry (`jokko-back` & `jokko-front`)

Ce document explique comment **Sentry Error Monitoring** est configuré dans **Jokko Business**, ce qui est capturé (ou volontairement ignoré) et comment activer les DSN en production.

---

## 1. Principes d'architecture retenus

1. **Actif uniquement en production** :
   - **Backend** (`src/config/sentry.ts`) : activé uniquement si `NODE_ENV=production` **et** `SENTRY_DSN` est une URL HTTP(S) valide. En local (`development`) et en CI (`test`), aucun événement n'est jamais envoyé.
   - **Frontend** (`src/utils/sentry.ts`) : activé uniquement sur un build de production (`import.meta.env.PROD === true`) **et** si `VITE_SENTRY_DSN` est défini.
2. **Error Monitoring seul (zéro surcharge & maîtrise du quota gratuit)** :
   - `tracesSampleRate: 0`, `replaysSessionSampleRate: 0`, `replaysOnErrorSampleRate: 0` (5 000 erreurs/mois gratuites sans brûler le quota avec du tracing/replays).
3. **Zéro fuite de données sensibles (PII / Secrets)** :
   - Aucune donnée personnelle par défaut (SDK v11 sans collecte PII) + `beforeSend` côté backend (`sanitizeSentryEvent`) qui supprime systématiquement les cookies et remplace par `[Filtered]` tout en-tête ou champ contenant `authorization`, `cookie`, `password`, `token`, `secret`, `api_key`.
   - Aucun e-mail, téléphone ou mot de passe utilisateur n'est envoyé : seuls `userId`, `shopId`, `role` et `errorId` sont transmis comme tags/contexte technique.
4. **Dégradation gracieuse & compatibilité IPv4/VPS OVH** :
   - Si Sentry est bloqué par un bloqueur de publicité (Brave, uBlock) ou temporairement indisponible, tous les appels sont isolés en `try/catch` et n'affectent jamais l'application.
   - `dns.setDefaultResultOrder("ipv4first")` est appelé avant `Sentry.init()` côté backend afin d'éviter les `403 Forbidden` du pare-feu Google Cloud devant `ingest.de.sentry.io` sur certaines plages IPv6 OVH.

---

## 2. Ce qui est capturé (et ce qui est filtré)

### Backend (`jokko-back`)
- **Capturé :**
  - Les **vraies erreurs techniques inattendues (`500`)** qui atteignent la branche 3 de `src/middlewares/error-handler.middleware.ts`, corrélées avec le même **`errorId`** (`ERR-XXXXXXXX`) que dans les logs Winston et la réponse client.
  - Les exceptions fatales non gérées (`uncaughtException`, `unhandledRejection`) dans `src/index.ts`.
- **Volontairement NON envoyé à Sentry (0 bruit) :**
  - Toutes les erreurs métier contrôlées (`AppError` : `400`, `401`, `403`, `404`, `409`, `422`, `503` maintenance/circuit-breaker).
  - Les erreurs techniques mappées attendues (`INVALID_JSON`, `FILE_TOO_LARGE`, `P2002` doublon, JWT expiré).

### Frontend (`jokko-front`)
- **Capturé :**
  - Tout crash de rendu React intercepté par `<AppErrorBoundary />` (`src/components/AppErrorBoundary.tsx`), qui remplace l'écran blanc par un écran propre *« Une erreur inattendue est survenue · Recharger la page »*.
  - Toute exception JavaScript globale non interceptée en production.
- **Volontairement ignoré (`shouldIgnoreBrowserError`) :**
  - Bruit navigateur non actionnable (`ResizeObserver loop`, `Network Error`, `Failed to fetch`, `Load failed`, `AbortError`, extensions `chrome-extension://` / `moz-extension://`).

---

## 3. Activation en production (Checklist)

### A. Backend — VPS OVH (`/srv/api_jokko/shared/.env`)
Connecté en tant que **`deploy`** sur le VPS :
1. Édite `/srv/api_jokko/shared/.env` et ajoute :
   ```env
   SENTRY_DSN="https://<TA_CLE>@o<ORG>.ingest.<REGION>.sentry.io/<PROJECT_BACK_ID>"
   SENTRY_ENVIRONMENT="production"
   ```
2. Recharge PM2 avec `--update-env` (ou pousse un commit sur `master` pour déclencher la CI/CD) :
   ```bash
   pm2 restart /srv/api_jokko/app/ecosystem.config.cjs --update-env
   ```
3. Vérifie dans les logs PM2 que Sentry a bien démarré :
   ```bash
   pm2 logs jokko-api --lines 20 --nostream
   ```
   Tu dois voir : `🛡️ Sentry Error Monitoring activé {"environment":"production"}`.

### B. Frontend — Cloudflare Pages (`jokko-business.com`)
1. Ouvre **Cloudflare Dashboard → Workers & Pages → ton projet `jokko-front` → Settings → Variables and Secrets** (environnement **Production**).
2. Ajoute les variables :
   - `VITE_SENTRY_DSN` = `https://<TA_CLE>@o<ORG>.ingest.<REGION>.sentry.io/<PROJECT_FRONT_ID>`
   - `VITE_SENTRY_ENVIRONMENT` = `production`
3. **Important (Vite)** : les variables `VITE_*` sont injectées au **build**. Déclenche un nouveau déploiement (push sur `master` ou *Retry deployment* dans Cloudflare Pages) pour qu'elles soient prises en compte.

---

## 4. Fichiers & Tests associés
- Backend : `src/config/sentry.ts`, `src/config/sentry.test.ts`, `src/config/env-config.ts`, `src/middlewares/error-handler.middleware.ts`, `src/index.ts`, `.env.example`.
- Frontend : `src/utils/sentry.ts`, `src/utils/sentry.test.ts`, `src/components/AppErrorBoundary.tsx`, `src/main.tsx`, `.env.example`.
