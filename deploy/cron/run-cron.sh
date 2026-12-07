#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────
# deploy/cron/run-cron.sh — call one secret-guarded cron endpoint.
#
# Usage:   run-cron.sh <job> [timeout-seconds]
# Example: * * * * *  /home/alamin/alaminn/cron/run-cron.sh email-queue 75
#
# Configuration (environment, normally set in the crontab header):
#   ALAMINN_APP_DIR           default /home/alamin/alaminn
#   ALAMINN_ENV_FILE          default $ALAMINN_APP_DIR/shared/.env
#   ALAMINN_CRON_BASE_URL     default http://127.0.0.1:3056
#   ALAMINN_CRON_LOCK_DIR     default /tmp/alaminn-cron
#   ALAMINN_CRON_VERBOSE      1 = also print successful runs to stderr
#   ALAMINN_CRON_ALLOW_REMOTE 1 = allow an https origin instead of loopback
#
# Security:
#   - CRON_SECRET is read from the environment file as data (never sourced
#     as shell code) and handed to curl in a config on stdin, so it is not
#     in the URL, the process list or any proxy access log.
#   - The request goes to the loopback application port, never through the
#     public proxy.
#   - A per-job lock (flock) stops a slow run from piling up.
#
# Exit status: 0 = 2xx response, or a run skipped because the previous one
# is still active. 1 = any failure; the response body goes to stderr so
# cron mail (MAILTO) and the journal show what went wrong.
# ─────────────────────────────────────────────────────────────────────
set -euo pipefail

JOB="${1:-}"
TIMEOUT="${2:-55}"
APP_DIR="${ALAMINN_APP_DIR:-/home/alamin/alaminn}"
ENV_FILE="${ALAMINN_ENV_FILE:-$APP_DIR/shared/.env}"
BASE_URL="${ALAMINN_CRON_BASE_URL:-http://127.0.0.1:3056}"
LOCK_DIR="${ALAMINN_CRON_LOCK_DIR:-${XDG_RUNTIME_DIR:-/tmp}/alaminn-cron-$(id -u)}"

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

if [[ ! "$JOB" =~ ^[a-z0-9][a-z0-9-]{0,63}$ ]]; then
  printf 'usage: %s <job> [timeout-seconds]\n' "$0" >&2
  exit 2
fi
if [[ ! "$TIMEOUT" =~ ^[0-9]+$ ]] || (( TIMEOUT < 5 || TIMEOUT > 3600 )); then
  die "timeout must be an integer between 5 and 3600 seconds"
fi

if [[ "$BASE_URL" =~ ^https?://(127\.0\.0\.1|localhost|\[::1\])(:[0-9]{1,5})?/?$ ]]; then
  BASE_URL="${BASE_URL%/}"
elif [[ "${ALAMINN_CRON_ALLOW_REMOTE:-}" == "1" && "$BASE_URL" =~ ^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?/?$ ]]; then
  BASE_URL="${BASE_URL%/}"
else
  die "base URL must be a loopback address (set ALAMINN_CRON_ALLOW_REMOTE=1 for an https origin)"
fi

[[ -r "$ENV_FILE" ]] || die "environment file is not readable: $ENV_FILE"
SECRET="$(read_env_value CRON_SECRET)"
# Only a conservative charset is accepted: anything else could be a quoting
# mistake in the environment file, and a mangled header would be sent to the
# application as a wrong secret.
[[ "$SECRET" =~ ^[A-Za-z0-9._~+/=-]{32,512}$ ]] ||
  die "CRON_SECRET is missing, too short or has an unsupported format in $ENV_FILE"

mkdir -p "$LOCK_DIR"
# A shared /tmp must not be able to redirect the lock file somewhere else.
[[ -d "$LOCK_DIR" && ! -L "$LOCK_DIR" && -O "$LOCK_DIR" ]] ||
  die "lock directory is not a directory owned by this user: $LOCK_DIR"
chmod 700 "$LOCK_DIR" 2>/dev/null || true
if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_DIR/$JOB.lock"
  if ! flock -n 9; then
    log info "skipped: the previous run is still active"
    exit 0
  fi
fi

BODY_FILE="$(mktemp "${TMPDIR:-/tmp}/alaminn-cron-body.XXXXXX")"
ERR_FILE="$(mktemp "${TMPDIR:-/tmp}/alaminn-cron-err.XXXXXX")"
trap 'rm -f "$BODY_FILE" "$ERR_FILE"' EXIT

START="$SECONDS"
CURL_STATUS=0
HTTP_CODE="$(
  printf 'header = "x-cron-secret: %s"\nurl = "%s"\n' "$SECRET" "$BASE_URL/api/cron/$JOB" |
    curl --config - --silent --show-error --max-time "$TIMEOUT" \
      --output "$BODY_FILE" --write-out '%{http_code}' 2>"$ERR_FILE"
)" || CURL_STATUS=$?
unset SECRET
DURATION=$(( SECONDS - START ))

if (( CURL_STATUS != 0 )); then
  log error "FAILED curl_exit=$CURL_STATUS http=$HTTP_CODE duration=${DURATION}s $(tr '\n' ' ' <"$ERR_FILE")"
  exit 1
fi
if [[ ! "$HTTP_CODE" =~ ^2[0-9][0-9]$ ]]; then
  log error "FAILED http=$HTTP_CODE duration=${DURATION}s"
  head -c 2000 "$BODY_FILE" >&2 || true
  printf '\n' >&2
  exit 1
fi

log info "ok http=$HTTP_CODE duration=${DURATION}s $(head -c 500 "$BODY_FILE" | tr '\n' ' ')"
