#!/usr/bin/env bash
# ==============================================================================
# Sauvegarde automatique PostgreSQL (Supabase) pour Jokko Business
# ------------------------------------------------------------------------------
# Utilisation :
#   ./scripts/backup-db.sh
#
# Variables d'environnement optionnelles :
#   BACKUP_DATABASE_URL  URL PostgreSQL (connexion directe ou Session Pooler port 5432)
#                        Repli sur DIRECT_URL puis DATABASE_URL (chargé depuis .env si présent)
#   BACKUP_DIR           Dossier de destination (défaut : ./backups)
#   RETENTION_DAYS       Nombre de jours de rétention (défaut : 30)
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

# Charger .env.production ou .env si les variables ne sont pas déjà exportées
if [ -z "${BACKUP_DATABASE_URL:-}" ] && [ -z "${DIRECT_URL:-}" ] && [ -z "${DATABASE_URL:-}" ]; then
  if [ -f "${PROJECT_DIR}/.env.production" ]; then
    set -a
    # shellcheck disable=SC1091
    source "${PROJECT_DIR}/.env.production"
    set +a
  elif [ -f "${PROJECT_DIR}/.env" ]; then
    set -a
    # shellcheck disable=SC1091
    source "${PROJECT_DIR}/.env"
    set +a
  fi
fi

DB_URL="${BACKUP_DATABASE_URL:-${DIRECT_URL:-${DATABASE_URL:-}}}"
BACKUP_DIR="${BACKUP_DIR:-${PROJECT_DIR}/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP="$(date -u +"%Y%m%d_%H%M%S")"
BACKUP_FILE="${BACKUP_DIR}/jokko_${TIMESTAMP}.dump"

if [ -z "${DB_URL}" ]; then
  echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] ERREUR : aucune URL PostgreSQL trouvée (BACKUP_DATABASE_URL, DIRECT_URL ou DATABASE_URL)." >&2
  exit 1
fi

if ! command -v pg_dump >/dev/null 2>&1; then
  echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] ERREUR : pg_dump introuvable. Installez postgresql-client (sudo apt install postgresql-client)." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Démarrage de la sauvegarde PostgreSQL..."

# --format=custom : compressé + restaurable sélectivement avec pg_restore
# --no-owner --no-acl : évite les erreurs de rôles propriétaires spécifiques à Supabase lors d'une restauration
pg_dump "${DB_URL}" \
  --format=custom \
  --no-owner \
  --no-acl \
  --file="${BACKUP_FILE}"

# Sécuriser les permissions (lecture/écriture uniquement par le propriétaire)
chmod 600 "${BACKUP_FILE}"

# Vérification d'intégrité : fichier non vide + table des matières lisible par pg_restore
if [ ! -s "${BACKUP_FILE}" ]; then
  echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] ERREUR : le fichier de sauvegarde est vide." >&2
  rm -f "${BACKUP_FILE}"
  exit 1
fi

if command -v pg_restore >/dev/null 2>&1; then
  pg_restore --list "${BACKUP_FILE}" >/dev/null
fi

FILE_SIZE="$(du -h "${BACKUP_FILE}" | cut -f1)"
echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Sauvegarde réussie : ${BACKUP_FILE} (${FILE_SIZE})"

# Rotation automatique : supprime les sauvegardes plus anciennes que RETENTION_DAYS jours
DELETED_COUNT="$(find "${BACKUP_DIR}" -maxdepth 1 -type f -name "jokko_*.dump" -mtime "+${RETENTION_DAYS}" -print -delete | wc -l)"
if [ "${DELETED_COUNT}" -gt 0 ]; then
  echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Rotation : ${DELETED_COUNT} ancienne(s) sauvegarde(s) (> ${RETENTION_DAYS} jours) supprimée(s)."
fi
