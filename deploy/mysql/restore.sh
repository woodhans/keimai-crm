#!/usr/bin/env bash
# Restore a KeiMai CRM full backup produced by backup.sh.
# Destructive: always confirm the target database before running.
set -euo pipefail

export TZ=Asia/Shanghai

BACKUP_FILE="${1:-}"
DB_HOST="${DB_MASTER_HOST:-mysql-master}"
DB_PORT="${DB_MASTER_PORT:-3306}"
DB_NAME="${DB_NAME:-keimai}"
DB_USER="${DB_USER:-keimai}"
DB_PASSWORD="${DB_PASSWORD:-}"
CONTAINER="${MYSQL_CONTAINER:-keimai-mysql-master}"
USE_DOCKER="${USE_DOCKER:-true}"
CONFIRM="${CONFIRM_RESTORE:-false}"

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S.%3N')" "$*"
}

fail() {
  log "ERROR: $*"
  exit 1
}

[ -n "$BACKUP_FILE" ] || fail "usage: restore.sh /path/to/<db>_full.sql.gz"
[ -f "$BACKUP_FILE" ] || fail "backup file not found: $BACKUP_FILE"
[ -s "$BACKUP_FILE" ] || fail "backup file is empty: $BACKUP_FILE"
[ "$CONFIRM" = "true" ] || fail "set CONFIRM_RESTORE=true after verifying the target database"

BACKUP_DIR="$(dirname "$BACKUP_FILE")"
if [ -f "$BACKUP_DIR/SHA256SUMS" ]; then
  (cd "$BACKUP_DIR" && sha256sum -c SHA256SUMS) || fail "checksum verification failed"
  log "Checksum verified"
else
  log "WARNING: SHA256SUMS not found, skipping checksum verification"
fi

if [[ "$BACKUP_FILE" == *.gz ]]; then
  DECOMPRESS=(gzip -cd)
else
  DECOMPRESS=(cat)
fi

log "Restoring $BACKUP_FILE into ${DB_NAME} on ${DB_HOST}:${DB_PORT}"

if [ "$USE_DOCKER" = "true" ]; then
  "${DECOMPRESS[@]}" "$BACKUP_FILE" \
    | docker exec -i \
        -e MYSQL_PWD="$DB_PASSWORD" \
        "$CONTAINER" \
        mysql --default-character-set=utf8mb4 -h 127.0.0.1 -P 3306 -u "$DB_USER" "$DB_NAME" \
    || fail "mysql restore failed"
else
  "${DECOMPRESS[@]}" "$BACKUP_FILE" \
    | MYSQL_PWD="$DB_PASSWORD" mysql \
        --default-character-set=utf8mb4 -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME" \
    || fail "mysql restore failed"
fi

log "Restore completed. Run the migration verification queries in docs/ddl/V2.1_increment.sql next."
