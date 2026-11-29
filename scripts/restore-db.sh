#!/usr/bin/env bash
# ==============================================================================
# Restauration contrôlée d'une sauvegarde PostgreSQL Jokko Business
# ------------------------------------------------------------------------------
# Utilisation :
#   ./scripts/restore-db.sh <fichier.dump> <TARGET_DATABASE_URL>
#
# Exemple (test sur une base de staging/locale) :
#   ./scripts/restore-db.sh ./backups/jokko_20261122_030000.dump "postgresql://user:pass@localhost:5432/jokko_test"
# ==============================================================================

set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "Usage : $0 <chemin_fichier.dump> <TARGET_DATABASE_URL>" >&2
  exit 1
fi

DUMP_FILE="$1"
TARGET_DB_URL="$2"

if [ ! -f "${DUMP_FILE}" ]; then
  echo "ERREUR : fichier introuvable : ${DUMP_FILE}" >&2
  exit 1
fi

if ! command -v pg_restore >/dev/null 2>&1; then
  echo "ERREUR : pg_restore introuvable. Installez postgresql-client." >&2
  exit 1
fi

echo "Vérification de l'archive ${DUMP_FILE}..."
pg_restore --list "${DUMP_FILE}" >/dev/null

echo ""
echo "ATTENTION : cette opération va ÉCRASER les tables existantes dans la base cible."
read -r -p "Tapez RESTAURER pour confirmer : " CONFIRM

if [ "${CONFIRM}" != "RESTAURER" ]; then
  echo "Restauration annulée."
  exit 0
fi

echo "Restauration en cours..."
pg_restore \
  --dbname="${TARGET_DB_URL}" \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl \
  --single-transaction \
  "${DUMP_FILE}"

echo "✅ Restauration terminée avec succès."
