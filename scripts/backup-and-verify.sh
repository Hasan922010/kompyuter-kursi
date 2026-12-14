#!/usr/bin/env bash
# Daily PostgreSQL backup + automated restore-verification drill for kompyuter-kursi.
# Usage:
#   ./scripts/backup-and-verify.sh           # backup (auto-verifies restore on Sundays)
#   ./scripts/backup-and-verify.sh --verify  # backup + immediate restore drill & RTO measurement
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/kompyuter-kursi}"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
VERIFY=0
if [ "${1:-}" = "--verify" ] || [ "$(date +%u)" = "7" ]; then
  VERIFY=1
fi

cd "$APP_DIR"
DB_USER=$(grep -E '^POSTGRES_USER=' .env | cut -d= -f2 | tr -d '\r'); DB_USER="${DB_USER:-crm}"
DB_NAME=$(grep -E '^POSTGRES_DB=' .env | cut -d= -f2 | tr -d '\r'); DB_NAME="${DB_NAME:-kompyuter_kursi}"

mkdir -p "$BACKUP_DIR"
STAMP=$(date +%Y-%m-%d_%H%M)
DUMP_FILE="$BACKUP_DIR/crm_${STAMP}.dump"

echo "[backup] Dumping $DB_NAME -> $DUMP_FILE"
docker compose exec -T db pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc --no-owner --no-privileges > "$DUMP_FILE"
test -s "$DUMP_FILE" || { echo "[backup] ERROR: dump file is empty" >&2; exit 1; }
SIZE=$(du -h "$DUMP_FILE" | cut -f1)
echo "[backup] OK ($SIZE)"

# Prune backups older than retention window (never touches manual neondb_backup.sql)
find "$BACKUP_DIR" -name 'crm_*.dump' -type f -mtime "+$RETENTION_DAYS" -delete

if [ "$VERIFY" -eq 1 ]; then
  TEST_DB="_restore_verify_${STAMP//[^0-9]/}"
  START_TS=$(date +%s)
  cleanup() {
    docker compose exec -T db psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
      -c "DROP DATABASE IF EXISTS \"$TEST_DB\";" >/dev/null 2>&1 || true
  }
  trap cleanup EXIT

  echo "[verify] Starting restore drill into $TEST_DB"
  docker compose exec -T db psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "CREATE DATABASE \"$TEST_DB\";" >/dev/null
  docker compose exec -T db pg_restore -U "$DB_USER" -d "$TEST_DB" --no-owner --no-privileges < "$DUMP_FILE"

  COUNTS=$(docker compose exec -T db psql -U "$DB_USER" -d "$TEST_DB" -t -A -F'|' \
    -c "SELECT (SELECT count(*) FROM students), (SELECT count(*) FROM payments), (SELECT count(*) FROM attendance), (SELECT count(*) FROM users);")
  END_TS=$(date +%s)
  RTO=$((END_TS - START_TS))

  IFS='|' read -r S_CNT P_CNT A_CNT U_CNT <<< "$COUNTS"
  if [ "${S_CNT:-0}" -le 0 ] || [ "${U_CNT:-0}" -le 0 ]; then
    echo "[verify] FAILED: unexpected row counts ($COUNTS)" >&2
    exit 1
  fi
  echo "[verify] PASS: RTO=${RTO}s | students=$S_CNT payments=$P_CNT attendance=$A_CNT users=$U_CNT"
fi
