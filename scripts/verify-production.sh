#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════════════════
#  Alaminn.info — Pre-deploy local verification sequence (Category A — Active)
# ══════════════════════════════════════════════════════════════════════════════
#
#  PURPOSE
#    Runs the safe, offline-capable pre-deploy verification pipeline against
#    the current checkout: Node.js version check, lockfile install, Prisma
#    client generation for the target provider, schema parity check, lint,
#    typecheck, unit tests, and production standalone build (with 3072 MB heap).
#    Does NOT require a live HTTP server; run `npm run test:disposable`
#    separately to execute API & security tests against a disposable DB.
#
#  USAGE
#    bash scripts/verify-production.sh                 # default: mysql
#    DATABASE_PROVIDER=sqlite bash scripts/verify-production.sh
#
#  PREREQUISITES
#    - Node.js 22.22.3 (matching `.nvmrc`) on PATH (`node`).
#    - npm on PATH.
#    - Run from anywhere — the script cds into the project root automatically.
#    - Network access for `npm ci` if node_modules is not cached.
#    - Canonical `.env.config` is validated separately with:
#        NODE_ENV=production npm run env:check
# ══════════════════════════════════════════════════════════════════════════════
set -euo pipefail
cd "$(dirname "$0")/.."

EXPECTED_NODE="v$(tr -d '[:space:]' < .nvmrc)"
ACTUAL_NODE="$(node --version)"
TARGET_PROVIDER="${DATABASE_PROVIDER:-mysql}"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=3072}"
export DATABASE_PROVIDER="$TARGET_PROVIDER"

echo "=== Production Verification (provider=${TARGET_PROVIDER}) ==="
echo "1. Node version: ${ACTUAL_NODE} (expected ${EXPECTED_NODE})"
if [[ "$ACTUAL_NODE" != "$EXPECTED_NODE" ]]; then
  echo "   WARNING: Node.js ${ACTUAL_NODE} differs from .nvmrc (${EXPECTED_NODE})." >&2
fi

if [[ "${SKIP_NPM_CI:-0}" != "1" ]]; then
  echo "2. npm ci --no-audit --no-fund..."
  npm ci --no-audit --no-fund
else
  echo "2. npm ci skipped (SKIP_NPM_CI=1)"
fi

echo "3. prisma generate (${TARGET_PROVIDER})..."
node scripts/prisma-generate.mjs generate "$TARGET_PROVIDER"

echo "4. db:schema:check..."
npm run db:schema:check

echo "5. lint..."
npm run lint

echo "6. typecheck..."
npm run typecheck

echo "7. test:unit (live-server API tests run separately via npm run test:disposable)..."
npm run test:unit

echo "8. production build (NODE_OPTIONS=${NODE_OPTIONS})..."
NODE_ENV=production npm run build

echo "9. verifying embedded standalone Prisma provider (${TARGET_PROVIDER})..."
grep -q "provider = \"${TARGET_PROVIDER}\"" .next/standalone/node_modules/.prisma/client/schema.prisma

echo "=== ALL PRE-DEPLOY CHECKS PASSED ==="
