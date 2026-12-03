#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────
# deploy/cron/backup.sh — scheduled, verified database backup.
#
# Runs scripts/release-backup.mjs (online SQLite backup, or MariaDB dump
# with a scratch restore), then records the result so GET /api/cron/backup
# can report whether the last verified artifact is still recent and present.
#
# This script deletes nothing unless BACKUP_RETENTION_COUNT is set to a
# positive integer in the environment file, and it never touches the live
# database beyond the read the backup tool performs.
#
# Configuration (environment):
#   ALAMINN_BACKUP_APPROVED     must be 1 — the crontab line is the record
#                               of the operator's approval
#   ALAMINN_APP_DIR             default /home/alamin/alaminn
#   ALAMINN_ENV_FILE            default $ALAMINN_APP_DIR/shared/.env
#   ALAMINN_RELEASE_DIR         default $ALAMINN_APP_DIR/current
#   ALAMINN_BACKUP_DIR          default $ALAMINN_APP_DIR/backups
#   ALAMINN_BACKUP_STATUS_FILE  default $ALAMINN_BACKUP_DIR/.last-success.json
#   ALAMINN_NODE_BIN            default: node from PATH (>= 22.13)
#
# The application reads the same status file through BACKUP_STATUS_FILE.
# See docs/CRON-AND-BACKUP-SCHEDULE.md and docs/PHASE-5-DATABASE.md.
# ─────────────────────────────────────────────────────────────────────
set -euo pipefail
umask 077

JOB="backup"
APP_DIR="${ALAMINN_APP_DIR:-/home/alamin/alaminn}"
ENV_FILE="${ALAMINN_ENV_FILE:-$APP_DIR/shared/.env}"
RELEASE_DIR="${ALAMINN_RELEASE_DIR:-$APP_DIR/current}"
BACKUP_DIR="${ALAMINN_BACKUP_DIR:-$APP_DIR/backups}"
STATUS_FILE="${ALAMINN_BACKUP_STATUS_FILE:-$BACKUP_DIR/.last-success.json}"
NODE_BIN="${ALAMINN_NODE_BIN:-$(command -v node || true)}"

# Success goes to syslog only; errors also go to stderr so cron mail (MAILTO)
# reports them. Without `logger` everything goes to stderr instead.
log() {
  local level="$1" line have_logger=0
  shift
  line="$(date -u +%Y-%m-%dT%H:%M:%SZ) [$JOB] $*"
  if command -v logger >/dev/null 2>&1; then
    have_logger=1
    if [[ "$level" == "error" ]]; then
      logger -p user.err -t alaminn-cron -- "$line" || true
    else
      logger -p user.info -t alaminn-cron -- "$line" || true
    fi
  fi
  if [[ "$level" == "error" || "$have_logger" == "0" || "${ALAMINN_CRON_VERBOSE:-}" == "1" ]]; then
    printf '%s\n' "$line" >&2
  fi
}

die() {
  log error "$*"
  exit 1
}

# Read one KEY=value line from the environment file as data. The value is
# validated by the caller, so nothing here is ever evaluated.
read_env_value() {
  local key="$1" raw
  raw="$(sed -n -e "s/^${key}=//p" -e "s/^export ${key}=//p" "$ENV_FILE" | tail -n 1)"
  raw="${raw%$'\r'}"
  if [[ "$raw" == \"*\" || "$raw" == \'*\' ]]; then
    raw="${raw:1:${#raw}-2}"
  fi
  printf '%s' "$raw"
}

resolve_script() {
  local name="$1" candidate
  for candidate in "$RELEASE_DIR/$name" "$RELEASE_DIR/scripts/$name"; do
    if [[ -f "$candidate" ]]; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  return 1
}

file_size() {
  stat -c %s "$1" 2>/dev/null || stat -f %z "$1" 2>/dev/null || printf ''
}

dir_mode() {
  stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1" 2>/dev/null || printf ''
}

# A directory that anyone but the owner can write to is not private backup
# storage, whatever the umask was when it was created.
assert_private_dir() {
  local dir="$1" mode
  mode="$(dir_mode "$dir")"
  [[ "$mode" =~ ^[0-7]{3,4}$ ]] || die "cannot read the mode of $dir"
  if (( (8#$mode & 8#022) != 0 )); then
    die "$dir must not be writable by group or others (mode $mode)"
  fi
}

is_within() {
  [[ "$1" == "$2"/* ]]
}

[[ "${ALAMINN_BACKUP_APPROVED:-}" == "1" ]] ||
  die "refusing to back up: set ALAMINN_BACKUP_APPROVED=1 in the crontab line after approving the target (docs/PHASE-5-DATABASE.md)"

[[ -x "$NODE_BIN" ]] || die "node not found (set ALAMINN_NODE_BIN)"
"$NODE_BIN" -e 'const [maj, min] = process.versions.node.split(".").map(Number); process.exit(maj > 22 || (maj === 22 && min >= 13) ? 0 : 1)' ||
  die "Node.js >= 22.13 is required (node:sqlite online backup)"

[[ -r "$ENV_FILE" ]] || die "environment file is not readable: $ENV_FILE"
[[ "$BACKUP_DIR" == /* ]] || die "backup directory must be an absolute path: $BACKUP_DIR"
[[ "$STATUS_FILE" == /* ]] || die "status file must be an absolute path: $STATUS_FILE"

# `node --env-file` never overrides an inherited variable, so an exported
# DATABASE_URL (CI, pm2, a sourced shell) would silently redirect the backup to
# another database. The environment file is the declared target: read the keys
# the backup tool uses with Node's own parser, with those keys removed from the
# inherited environment, and re-apply the file's values for the run.
FILE_ENV=()
ENV_FILE_READ=0
while IFS= read -r -d '' pair; do
  if [[ "$pair" == "ALAMINN_ENV_FILE_READ=1" ]]; then
    ENV_FILE_READ=1
  else
    FILE_ENV+=("$pair")
  fi
done < <(
  env -u DATABASE_URL -u NODE_ENV -u BACKUP_VERIFY_DATABASE_URL \
    "$NODE_BIN" --env-file="$ENV_FILE" -e '
      for (const key of ["DATABASE_URL", "NODE_ENV", "BACKUP_VERIFY_DATABASE_URL"]) {
        if (Object.hasOwn(process.env, key)) process.stdout.write(`${key}=${process.env[key]}\0`);
      }
      process.stdout.write("ALAMINN_ENV_FILE_READ=1\0");
    '
)
[[ "$ENV_FILE_READ" == "1" ]] || die "cannot read the environment file: $ENV_FILE"

FILE_DATABASE_URL=""
for pair in "${FILE_ENV[@]}"; do
  if [[ "$pair" == DATABASE_URL=* ]]; then
    FILE_DATABASE_URL="${pair#DATABASE_URL=}"
  fi
done
[[ -n "$FILE_DATABASE_URL" ]] || die "the environment file does not define DATABASE_URL: $ENV_FILE"
if [[ -n "${DATABASE_URL:-}" && "$DATABASE_URL" != "$FILE_DATABASE_URL" ]]; then
  log info "ignoring the inherited DATABASE_URL; the environment file is the backup target"
fi

BACKUP_SCRIPT="$(resolve_script release-backup.mjs)" ||
  die "release-backup.mjs not found under $RELEASE_DIR"
RETENTION_SCRIPT="$(resolve_script backup-retention.mjs)" ||
  die "backup-retention.mjs not found under $RELEASE_DIR"

# A release directory or a repository checkout is not backup storage: it is
# replaced or deleted by the next deploy.
for forbidden in "$RELEASE_DIR" "$APP_DIR/releases" "$APP_DIR/staging"; do
  if is_within "$BACKUP_DIR" "$forbidden"; then
    die "a release directory is not backup storage: $BACKUP_DIR"
  fi
done
if [[ -e "$BACKUP_DIR/.git" ]]; then
  die "a repository checkout is not backup storage: $BACKUP_DIR"
fi

if [[ ! -d "$BACKUP_DIR" ]]; then
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
fi
assert_private_dir "$BACKUP_DIR"

STATUS_DIR="$(dirname "$STATUS_FILE")"
if [[ ! -d "$STATUS_DIR" ]]; then
  mkdir -p "$STATUS_DIR"
  chmod 700 "$STATUS_DIR"
fi
assert_private_dir "$STATUS_DIR"

# The backup tool never replaces an existing artifact, so a second run in the
# same second would fail: wait for the clock instead.
for _ in 1 2 3 4 5; do
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  PREFIX="$BACKUP_DIR/alaminn-info-backup-$STAMP"
  if [[ ! -e "$PREFIX.sqlite" && ! -e "$PREFIX.sql.gz" ]]; then
    break
  fi
  sleep 1
done
START="$SECONDS"

# --approved: installing this crontab line is the operator's decision; the
# tool still refuses a production or network source without it.
if ! env "${FILE_ENV[@]}" "$NODE_BIN" --env-file="$ENV_FILE" "$BACKUP_SCRIPT" "$PREFIX" --approved; then
  die "release-backup.mjs failed — the status file was not updated"
fi

if [[ -f "$PREFIX.sqlite" ]]; then
  ARTIFACT="$PREFIX.sqlite"
  PROVIDER="sqlite"
elif [[ -f "$PREFIX.sql.gz" ]]; then
  ARTIFACT="$PREFIX.sql.gz"
  PROVIDER="mariadb"
else
  die "release-backup.mjs reported success but published no artifact"
fi

BYTES="$(file_size "$ARTIFACT")"
[[ "$BYTES" =~ ^[1-9][0-9]*$ ]] || die "cannot read the size of $ARTIFACT"
SHA256="$(sha256sum "$ARTIFACT" 2>/dev/null | awk '{print $1}' || shasum -a 256 "$ARTIFACT" | awk '{print $1}')"
[[ "$SHA256" =~ ^[0-9a-f]{64}$ ]] || die "cannot hash $ARTIFACT"
COMPLETED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

"$NODE_BIN" -e '
const fs = require("node:fs");
const [file, completedAt, artifact, bytes, sha256, provider] = process.argv.slice(1);
const temp = `${file}.tmp-${process.pid}`;
fs.writeFileSync(
  temp,
  `${JSON.stringify({ completedAt, artifact, bytes: Number(bytes), sha256, provider }, null, 2)}\n`,
  { mode: 0o600 },
);
fs.renameSync(temp, file);
' "$STATUS_FILE" "$COMPLETED_AT" "$ARTIFACT" "$BYTES" "$SHA256" "$PROVIDER"

DURATION=$(( SECONDS - START ))
log info "ok provider=$PROVIDER artifact=$ARTIFACT bytes=$BYTES sha256=$SHA256 duration=${DURATION}s"

# Retention is opt-in: a positive BACKUP_RETENTION_COUNT lets this script
# delete scheduled archives that are beyond both the keep count and the age
# window. Anything else (including an empty value) never deletes.
KEEP="$(read_env_value BACKUP_RETENTION_COUNT)"
MAX_AGE_DAYS="$(read_env_value BACKUP_RETENTION_MAX_AGE_DAYS)"
if [[ "$KEEP" =~ ^[1-9][0-9]{0,4}$ ]]; then
  RETENTION_ARGS=(--directory "$BACKUP_DIR" --keep "$KEEP")
  if [[ "$MAX_AGE_DAYS" =~ ^[1-9][0-9]{0,4}$ ]]; then
    RETENTION_ARGS+=(--max-age-days "$MAX_AGE_DAYS")
  fi
  "$NODE_BIN" "$RETENTION_SCRIPT" "${RETENTION_ARGS[@]}"
  log info "retention applied keep=$KEEP maxAgeDays=${MAX_AGE_DAYS:-default}"
else
  log info "retention disabled — archives accumulate in $BACKUP_DIR"
fi
