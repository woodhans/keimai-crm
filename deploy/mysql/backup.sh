#!/usr/bin/env bash
# MySQL 8 full backup + binlog index snapshot for KeiMai CRM.
# Runs inside the intranet; never exposes DB ports publicly.
set -euo pipefail

export TZ=Asia/Shanghai

BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/keimai/mysql}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
DB_HOST="${DB_MASTER_HOST:-mysql-master}"
DB_PORT="${DB_MASTER_PORT:-3306}"
DB_NAME="${DB_NAME:-keimai}"
DB_USER="${DB_USER:-keimai}"
DB_PASSWORD="${DB_PASSWORD:-}"
CONTAINER="${MYSQL_CONTAINER:-keimai-mysql-master}"
USE_DOCKER="${USE_DOCKER:-true}"

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S.%3N')" "$*"
}

fail() {
  log "ERROR: $*"
  exit 1
}

command -v gzip >/dev/null 2>&1 || fail "gzip is required"

mkdir -p "$BACKUP_ROOT" || fail "cannot create backup root: $BACKUP_ROOT"
STAMP="$(date '+%Y%m%dT%H%M%S')"
TARGET_DIR="$BACKUP_ROOT/$STAMP"
mkdir -p "$TARGET_DIR" || fail "cannot create target dir: $TARGET_DIR"

DUMP_FILE="$TARGET_DIR/${DB_NAME}_full.sql"
COMPRESSED_FILE="$DUMP_FILE.gz"

log "Starting full backup of ${DB_NAME} from ${DB_HOST}:${DB_PORT}"

if [ "$USE_DOCKER" = "true" ]; then
  docker exec \
    -e MYSQL_PWD="$DB_PASSWORD" \
    "$CONTAINER" \
    mysqldump --single-transaction --quick --routines --triggers --events \
      --set-gtid-purged=OFF --default-character-set=utf8mb4 \
      -h 127.0.0.1 -P 3306 -u "$DB_USER" "$DB_NAME" \
    | gzip -9 > "$COMPRESSED_FILE" \
    || fail "mysqldump failed"
else
  MYSQL_PWD="$DB_PASSWORD" mysqldump \
    --single-transaction --quick --routines --triggers --events \
    --set-gtid-purged=OFF --default-character-set=utf8mb4 \
    -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME" \
    | gzip -9 > "$COMPRESSED_FILE" \
    || fail "mysqldump failed"
fi

if [ ! -s "$COMPRESSED_FILE" ]; then
  fail "backup file is empty: $COMPRESSED_FILE"
fi

sha256sum "$COMPRESSED_FILE" > "$TARGET_DIR/SHA256SUMS"
printf 'database=%s\nhost=%s\nport=%s\nstarted_at=%s\ntimezone=%s\n' \
  "$DB_NAME" "$DB_HOST" "$DB_PORT" "$STAMP" "$TZ" > "$TARGET_DIR/manifest.txt"

log "Backup written: $COMPRESSED_FILE"
log "Checksum: $(cut -d' ' -f1 < "$TARGET_DIR/SHA256SUMS")"

find "$BACKUP_ROOT" -maxdepth 1 -mindepth 1 -type d -mtime "+$RETENTION_DAYS" -print0 \
  | while IFS= read -r -d '' stale; do
      log "Removing expired backup: $stale"
      rm -rf -- "$stale"
    done

log "Backup completed successfully"
