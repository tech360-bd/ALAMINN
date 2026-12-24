#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────
# deploy/deploy-release.sh — Deploy a specific commit (Category D SSH helper)
# Runs pre-release backup, env check, Prisma generation, schema parity and
# migrations before switching `current`; still prefer the Category A workflow
# (scripts/verify-production.sh + docs/PRODUCTION-DEPLOYMENT-GUIDE.md) for
# production releases.
# ─────────────────────────────────────────────────────────────────────
# Usage:
#   ./deploy-release.sh <commit-sha>
#
# Requirements:
#   - SSH key at ~/.ssh/deploy_key
#   - SSH host key verified (in ~/.ssh/known_hosts)
#   - Deploy user on server with access to ~/alaminn.info
#
# Safety:
#   - Requires manual approval (never runs automatically)
#   - Versioned release directory (previous releases preserved)
#   - Automatic rollback on health check failure
#   - Never deletes or overwrites existing production data
# ─────────────────────────────────────────────────────────────────────
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <commit-sha>"
  echo "Example: $0 a45a1abb9f6984ae562c74b8c67731d6df2bbba6"
  exit 1
fi

TARGET_SHA="$1"
HOST="${DEPLOY_HOST:-100.72.91.1}"
USER="${DEPLOY_USER:-deploy}"
PORT="${DEPLOY_PORT:-22}"
APP_DIR="${APP_DIR:-$HOME/alaminn.info}"
SSH_KEY="${DEPLOY_SSH_KEY:-$HOME/.ssh/deploy_key}"
RELEASES_DIR="${APP_DIR}/releases"
BRANCH="main"
REPO="tech360-bd/ALAMINN"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3056/api/health}"

echo "===== Deploying Commit ====="
echo "SHA: ${TARGET_SHA}"
echo "Host: ${HOST}"
echo "User: ${USER}"
echo "App Dir: ${APP_DIR}"

# Verify SSH connectivity
if ! ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
     -o ConnectTimeout=10 -o BatchMode=yes \
     "${USER}@${HOST}" "echo 'SSH_OK'" 2>/dev/null; then
  echo "❌ SSH connection failed."
  exit 1
fi

# Verify the commit exists locally before deploying
if ! git cat-file -t "${TARGET_SHA}" >/dev/null 2>&1; then
  echo "❌ Commit ${TARGET_SHA} not found locally."
  exit 1
fi

# Create versioned release directory
RELEASE_DIR="${RELEASES_DIR}/$(date +%Y%m%d-%H%M%S)"
echo "Creating release directory: ${RELEASE_DIR}"

ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "mkdir -p ${RELEASES_DIR}"

# Fetch the commit on the remote server
echo "Fetching commit on remote server..."
ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "cd ${APP_DIR} && git fetch origin ${TARGET_SHA}"

# Create git worktree from the target commit
echo "Creating git worktree at ${RELEASE_DIR}..."
ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "cd ${APP_DIR} && git worktree add ${RELEASE_DIR} ${TARGET_SHA}"

# Install dependencies (lockfile-based, no audit)
echo "Installing dependencies..."
ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "cd ${RELEASE_DIR} && npm ci --no-audit --no-fund"

# A fresh git worktree has no gitignored .env.config; copy it from the active
# release with strict permissions before any env/migration/build step. Never
# print its contents.
echo "Copying canonical environment file from the active release..."
ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "test -f '${APP_DIR}/current/.env.config' && install -m 600 '${APP_DIR}/current/.env.config' '${RELEASE_DIR}/.env.config'"

# Pre-release safety gates: validate env, generate the provider-matched Prisma
# client, check schema parity, and build BEFORE touching the database.
echo "Validating environment and generating Prisma client..."
ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "cd ${RELEASE_DIR} && NODE_ENV=production npm run env:check && npm run db:generate && npm run db:schema:check"

echo "Building production version..."
ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "cd ${RELEASE_DIR} && NODE_OPTIONS=\"--max-old-space-size=3072\" npm run build"

echo "Taking pre-release database backup..."
ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "cd ${RELEASE_DIR} && NODE_ENV=production npm run db:backup"

echo "Applying production migrations..."
ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "cd ${RELEASE_DIR} && NODE_ENV=production npm run db:migrate:release"

# Switch the symlink to the new release
echo "Switching traffic to new release..."
ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "cd ${APP_DIR} && ln -sfn '${RELEASE_DIR}' current"

# Reload PM2 service
echo "Reloading PM2 service..."
ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
    "${USER}@${HOST}" "pm2 reload alaminn-info --update-no-deps || pm2 restart alaminn-info || systemctl restart alaminn-info"

# Health check with retry
echo "Running health check..."
HEALTH_OK=false
for i in $(seq 1 15); do
  HTTP_CODE=$(ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
              -o ConnectTimeout=10 "${USER}@${HOST}" \
              "curl -s -o /dev/null -w '%{http_code}' ${HEALTH_URL}" 2>/dev/null || echo "000")
  echo "Attempt ${i}: HTTP ${HTTP_CODE}"
  if [ "$HTTP_CODE" = "200" ]; then
    HEALTH_OK=true
    break
  fi
  sleep 1
done

if [ "$HEALTH_OK" = true ]; then
  echo "✅ Deployment successful — health check passed."
  echo "Release: ${RELEASE_DIR}"
  exit 0
else
  echo "❌ Health check failed — rolling back..."
  PREVIOUS=$(ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
             "${USER}@${HOST}" "CURRENT_REAL=\$(readlink -f '${APP_DIR}/current' 2>/dev/null || true); \
              for d in \$(ls -1dr '${RELEASES_DIR}'/*/ 2>/dev/null); do \
                d=\${d%/}; \
                if [ \"\$(readlink -f \"\$d\" 2>/dev/null)\" != \"\$CURRENT_REAL\" ]; then basename \"\$d\"; break; fi; \
              done")
  if [ -n "$PREVIOUS" ]; then
    ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
        "${USER}@${HOST}" "cd ${APP_DIR} && ln -sfn '${RELEASES_DIR}/${PREVIOUS}' current"
    ssh -i "$SSH_KEY" -p "$PORT" -o StrictHostKeyChecking=yes \
        "${USER}@${HOST}" "pm2 reload alaminn-info --update-no-deps || pm2 restart alaminn-info || systemctl restart alaminn-info"
    echo "✅ Rollback complete to ${PREVIOUS}"
  else
    echo "❌ No previous release to restore. Manual intervention required."
  fi
  exit 1
fi