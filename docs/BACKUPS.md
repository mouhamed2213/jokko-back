# Sauvegardes automatiques PostgreSQL — Jokko Business

## 1. Pourquoi faire ses propres backups même avec Supabase ?

- **Plan Supabase Free** : **aucune sauvegarde automatique** n'est incluse. En cas d'erreur humaine (`DELETE` sans `WHERE`, migration ratée, compte compromis), tout peut être perdu.
- **Plan Supabase Pro** : sauvegardes quotidiennes sur 7 jours, mais elles restent **chez le même prestataire** (Supabase).
- **Bonne pratique (principe 3-2-1)** : garder une copie quotidienne sur un **deuxième serveur indépendant** — ici ton **VPS OVH** — te protège même si le compte Supabase est inaccessible.

---

## 2. Points techniques importants (à comprendre)

1. **Quel port Supabase utiliser pour `pg_dump` ?**
   - Utilise l'URL de **connexion directe** ou du **Session Pooler (port `5432`)**, **pas** le Transaction Pooler (port `6543`) qui ne supporte pas les commandes de session de `pg_dump`.
   - Définis `BACKUP_DATABASE_URL` dans ton `.env.production` sur le VPS OVH si `DATABASE_URL` pointe sur le port `6543`.
2. **Pourquoi `--format=custom --no-owner --no-acl` ?**
   - `--format=custom` crée un fichier `.dump` déjà compressé et vérifiable avec `pg_restore --list`.
   - `--no-owner --no-acl` évite les erreurs de rôles propriétaires (`postgres`, `supabase_admin`) lorsque tu restaures sur une nouvelle base.
3. **Sécurité & RGPD/CDP** :
   - Le dossier `backups/` est en `chmod 700` et chaque `.dump` en `chmod 600` (lisible uniquement par ton utilisateur serveur).
   - Rotation automatique à **30 jours** (`RETENTION_DAYS=30`), cohérente avec la Politique de confidentialité.

---

## 3. Mise en place sur le VPS OVH (5 minutes)

### Étape A — Installer `postgresql-client` (version ≥ version PostgreSQL de Supabase, ex. 16 ou 17)
```bash
sudo apt update
sudo apt install -y postgresql-client
pg_dump --version
```

### Étape B — Rendre les scripts exécutables et faire un premier test manuel
```bash
cd /chemin/vers/jokko-back
chmod +x scripts/backup-db.sh scripts/restore-db.sh
./scripts/backup-db.sh
ls -lh backups/
```

### Étape C — Planifier le `cron` quotidien à 03h00 UTC (heure creuse Dakar)
```bash
crontab -e
```
Ajoute cette ligne (en adaptant `/chemin/vers/jokko-back`) :
```cron
0 3 * * * /chemin/vers/jokko-back/scripts/backup-db.sh >> /chemin/vers/jokko-back/logs/backup.log 2>&1
```

---

## 4. Règle d'or : tester une restauration (1 fois par trimestre)

Un backup jamais testé n'est pas un backup. Pour vérifier que tes `.dump` sont bien exploitables **sans toucher à la production** :

```bash
# Sur une base locale ou une base de test dédiée :
./scripts/restore-db.sh ./backups/jokko_YYYYMMDD_HHMMSS.dump "postgresql://user:pass@localhost:5432/jokko_restore_test"
```

---

## 5. Niveau supérieur (quand tu auras tes premiers clients payants)
- **Copie hors-site chiffrée** : synchroniser `backups/` vers un stockage objet (OVH Object Storage ou Cloudflare R2, gratuit jusqu'à 10 Go) avec `rclone` pour survivre même à une perte totale du VPS OVH.
- **Alerte en cas d'échec** : envoyer un ping vers un service gratuit comme *Healthchecks.io* à la fin du script pour recevoir un email si le cron de 3h00 ne s'est pas exécuté.
