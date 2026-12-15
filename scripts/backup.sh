#!/usr/bin/env bash
# Nightly-style backup for the docker compose stack in this repo.
#  - pg_dump of n8n's database and the "automation" business database
#  - n8n workflow + credential export (credentials stay encrypted with N8N_ENCRYPTION_KEY)
# Usage: ./scripts/backup.sh            (run from the repo root; output in ./backups/<timestamp>/)
# Cron:  15 2 * * * cd /opt/n8n-ai-automation-playbook && ./scripts/backup.sh >> backups/backup.log 2>&1
set -euo pipefail

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="backups/${STAMP}"
KEEP_DAYS="${KEEP_DAYS:-14}"
PGUSER="${POSTGRES_USER:-n8n}"

mkdir -p "${OUT}"

echo "[backup] dumping databases"
docker compose exec -T postgres pg_dump -U "${PGUSER}" -Fc n8n        > "${OUT}/n8n.dump"
docker compose exec -T postgres pg_dump -U "${PGUSER}" -Fc automation > "${OUT}/automation.dump"

echo "[backup] exporting workflows and credentials"
docker compose exec -T n8n n8n export:workflow --all --backup --output="/backups/${STAMP}/workflows/"
docker compose exec -T n8n n8n export:credentials --all --backup --output="/backups/${STAMP}/credentials/"

echo "[backup] pruning backups older than ${KEEP_DAYS} days"
find backups -mindepth 1 -maxdepth 1 -type d -mtime +"${KEEP_DAYS}" -exec rm -rf {} +

echo "[backup] done -> ${OUT}"
