#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-55432}"
PGUSER="${PGUSER:-elms}"
PGDATABASE="${PGDATABASE:-elms_dev}"

mkdir -p "${BACKUP_DIR}"
OUT_FILE="${BACKUP_DIR}/elms_${PGDATABASE}_${TIMESTAMP}.dump"

echo "Creating compressed PostgreSQL backup at ${OUT_FILE}..."
pg_dump --format=custom --no-owner --no-privileges \
  --host="${PGHOST}" --port="${PGPORT}" --username="${PGUSER}" "${PGDATABASE}" \
  --file="${OUT_FILE}"

sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"
echo "Backup complete: ${OUT_FILE}"
