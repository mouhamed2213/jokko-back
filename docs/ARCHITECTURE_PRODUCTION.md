# Architecture & Exploitation Production — Jokko Business

Vue d'ensemble complète de l'infrastructure, des flux de données, des plans commerciaux, des déploiements et de la reprise après incident de **Jokko Business**.

---

## 1. Topologie de production

```mermaid
flowchart LR
    User["Commerçant / Super Admin<br/>(PC, Android, iOS)"]
    CFPages["Cloudflare Pages<br/>jokko-business.com<br/>(SPA React / Vite)"]
    CFR2Assets["Cloudflare R2 (Public)<br/>assets.jokko-business.com<br/>(Logos, cachets, photos)"]
    CFProxy["Cloudflare DNS / CDN<br/>api.jokko-business.com"]
    VPS["VPS Ubuntu (OVH)<br/>Nginx (443) → PM2 (127.0.0.1:3000)<br/>Compte deploy (sans sudo)"]
    DB["Supabase PostgreSQL<br/>(Base de données)"]
    Mail["Mailtrap<br/>(E-mails transactionnels)"]
    CFR2Backups["Cloudflare R2 (Privé)<br/>jokko-backups<br/>(Dumps 30 jours)"]
    BetterStack["Better Stack<br/>(Uptime API + Heartbeat Backup)"]

    User --> CFPages
    User --> CFR2Assets
    User --> CFProxy --> VPS
    VPS --> DB
    VPS --> CFR2Assets
    VPS --> Mail
    VPS -. "cron 02h00 (pg_dump + rclone)" .-> CFR2Backups
    VPS -. "Heartbeat OK" .-> BetterStack
    BetterStack -. "Ping 3 min" .-> CFProxy
```

---

## 2. Services & domaines

| Service | Rôle | URL / Emplacement | Coût actuel |
| :--- | :--- | :--- | :--- |
| **Cloudflare Pages** | Hébergement frontend SPA (PoP Dakar) | `https://jokko-business.com` | Gratuit (bande passante illimitée) |
| **Cloudflare R2 (Assets)** | Stockage public logos, cachets, photos produits | `https://assets.jokko-business.com` (`jokko-assets`) | Gratuit (10 Go, egress illimité) |
| **Cloudflare R2 (Backups)** | Stockage privé hors-site des dumps BDD | Bucket privé `jokko-backups` | Gratuit (10 Go) |
| **VPS OVH (Ubuntu)** | Reverse proxy Nginx + API Node.js (`jokko-api`) | `https://api.jokko-business.com` (`/srv/api_jokko`) | VPS unique |
| **Supabase** | Base PostgreSQL (prod) + Storage (dev local) | Pooler EU West | Plan gratuit (avec backups 3-2-1) |
| **Mailtrap** | Envoi d'e-mails (vérification, reset MDP, invitations) | API Mailtrap | Transactionnel |
| **Better Stack** | Monitoring HTTP 24/7 + Heartbeat `Jokko DB Backup` | `uptime.betterstack.com` | Gratuit |

---

## 3. Sécurité serveur & applicative

### Serveur VPS
- **Séparation stricte des comptes** :
  - `ubuntu` : administration système uniquement (`sudo`, `apt`, `ufw`, `nginx`, `fail2ban`, `pm2 startup`). Ne lance jamais l'application.
  - `deploy` : aucun droit `sudo`, aucun SSH direct, propriétaire de `/srv/api_jokko` et du démon PM2 (`/home/deploy/.pm2`).
- **Durcissement** :
  - SSH par clé publique uniquement (`/etc/ssh/sshd_config.d/00-hardening.conf` : `PermitRootLogin no`, `PasswordAuthentication no`).
  - Pare-feu `ufw` : seuls `22`, `80`, `443` ouverts ; Node écoute sur `127.0.0.1:3000`.
  - `fail2ban` actif sur `sshd` (`backend = systemd`, ban 1 h après 5 échecs).
  - `unattended-upgrades` activé pour les patchs de sécurité Ubuntu.
  - Node.js 24 LTS, `pnpm` et `pm2` installés globalement via NodeSource (`/usr/bin/`), zéro `nvm`.

### Application
- **Cookies `HttpOnly` + `Secure` + `SameSite=Lax`** (`jokko_token` pour boutique, `jokko_sa_token` pour Super Admin) : même domaine racine (`jokko-business.com` + `api.jokko-business.com`), zéro JWT dans `localStorage`.
- **PM2** : `instances: 1`, `exec_mode: "fork"` (cohérence mémoire pour le SSE `/notifications/stream`), `pm2-logrotate` (`10M`, 14 jours, compression gzip), démarrage auto via `pm2-deploy.service`.

---

## 4. Grille commerciale & multi-boutiques

| Plan (`PlanType`) | Nom affiché | Mensuel (FCFA) | Annuel (-2 mois) | Points clés |
| :--- | :--- | :---: | :---: | :--- |
| `FREE` | Gratuit | 0 | 0 | Démarrage mono-boutique, facture Classic avec filigrane |
| `BASIC` | Starter | 6 500 | 65 000 | Factures sans filigrane + personnalisation, comparaisons analytics |
| `PRO` | Pro | 14 000 | 140 000 | Cachet/signature facture, rapports avancés & Alertes/Conseils |
| `PREMIUM` | Signature | 22 000 | 220 000 | Bénéfices détaillés, multi-boutiques & vue consolidée |

---

## 5. Procédure de déploiement

### Règle d'ordre
En cas de modification touchant le contrat API ou l'authentification, **toujours déployer `jokko-back` avant `jokko-front`**.

### Backend (`jokko-back`)
1. Depuis le poste de dev :
   ```bash
   pnpm --dir jokko-back build && pnpm --dir jokko-back test
   git -C jokko-back push origin master
   ```
2. Sur le VPS (depuis `ubuntu`) :
   ```bash
   sudo -iu deploy /srv/api_jokko/deploy.sh
   ```
   *(Verrou `flock`, `git pull --ff-only`, `pnpm install --frozen-lockfile`, `db:generate`, `db:deploy`, `build`, `pm2 restart`, healthcheck `127.0.0.1:3000/` avec rollback Git automatique en cas d'échec.)*

### Frontend (`jokko-front`)
```bash
pnpm --dir jokko-front build && pnpm --dir jokko-front test
git -C jokko-front push origin master
```
Cloudflare Pages compile et publie automatiquement `dist/` sur `https://jokko-business.com` en ~30 s.

---

## 6. Sauvegardes 3-2-1 & Restauration

### Automatisation (cron `deploy` à 02h00)
`/srv/api_jokko/backup.sh` exécute chaque nuit :
1. `pg_dump --no-owner --no-privileges "$DB_URL" | gzip` → `/srv/api_jokko/backups/db-YYYY-MM-DD_HH-MM.sql.gz`
2. Archive `shared/` (`.env`) → `/srv/api_jokko/backups/shared-YYYY-MM-DD_HH-MM.tar.gz`
3. Rétention locale : **14 jours** sur le VPS.
4. Copie hors-site via `rclone` → bucket privé Cloudflare R2 `jokko-backups/db/` (rétention **30 jours**).
5. Ping du **Heartbeat Better Stack** (`BACKUP_HEARTBEAT_URL`) uniquement si toutes les étapes réussissent.

### Restauration en cas d'incident
1. **Depuis le VPS** (ou après `rclone copy r2:jokko-backups/db/<fichier>.sql.gz /tmp/`) :
   ```bash
   gunzip -c /srv/api_jokko/backups/db-YYYY-MM-DD_HH-MM.sql.gz | psql "$DIRECT_URL"
   ```
2. **Pour une récupération partielle** (ex. une boutique ou quelques factures sans écraser les ventes du jour) : restaurer d'abord dans une base PostgreSQL temporaire, extraire les lignes concernées, puis les réinjecter proprement.

---

## 7. Routine de contrôle & dépannage rapide

```bash
# Santé générale (30 secondes / semaine)
df -h                                   # Disque < 80 %
free -h                                 # RAM disponible
sudo -iu deploy pm2 list                # jokko-api + pm2-logrotate online
sudo -iu deploy pm2 logs jokko-api --lines 40 --nostream
sudo fail2ban-client status sshd        # Activité anti-bruteforce
curl -I https://api.jokko-business.com  # Doit répondre HTTP/2 200
```
