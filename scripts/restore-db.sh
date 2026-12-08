#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup_file.dump> [target_database]"
  exit 1
fi

DUMP_FILE="$1"
TARGET_DB="${2:-${PGDATABASE:-elms_restore_drill}}"
PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-55432}"
PGUSER="${PGUSER:-elms}"

if [[ -f "${DUMP_FILE}.sha256" ]]; then
  sha256sum -c "${DUMP_FILE}.sha256"
fi

echo "Verifying archive TOC..."
pg_restore --list "${DUMP_FILE}" > /dev/null

echo "Restoring dump into target database '${TARGET_DB}'..."
psql --host="${PGHOST}" --port="${PGPORT}" --username="${PGUSER}" --dbname="postgres" \
  -c "DROP DATABASE IF EXISTS \"${TARGET_DB}\";" \
  -c "CREATE DATABASE \"${TARGET_DB}\";"

pg_restore --no-owner --no-privileges --exit-on-error \
  --host="${PGHOST}" --port="${PGPORT}" --username="${PGUSER}" \
  --dbname="${TARGET_DB}" "${DUMP_FILE}"

echo "Restore verified cleanly in '${TARGET_DB}'."
