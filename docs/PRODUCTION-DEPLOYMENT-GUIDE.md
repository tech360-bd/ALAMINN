# ALAMINN — Authoritative Production Deployment Guide

This document is the single canonical production operations guide for **alaminn.info** (`tech360-bd/ALAMINN`). It supersedes older notes referencing port `3000`, PM2 app name `alaminn`, `.env` with `$` expansion, or `bun` as the production runtime.

---

## 1. Runtime & Process Contract

| Parameter | Canonical Value | Notes |
|---|---|---|
| Runtime | **Node.js `22.22.3`** (`.nvmrc`) | Primary runtime for app, scripts, and mini-services (`npx tsx`) |
| Entrypoint | `node server.js` | Validates env/secrets & Prisma provider parity, then runs `.next/standalone/server.js` (or `server.standalone.js` in Docker) |
| Production HTTP Port (VPS) | **`3056`** (`PORT=3056`) | Container exposes internal `3000`; map to loopback `127.0.0.1:3056:3000` (or `127.0.0.1:3000:3000`) behind proxy |
| PM2 Application Name | **`alaminn-info`** (`ecosystem.config.cjs`) | Override via `PM2_APP_NAME` |
| Env Config File | **`.env.config`** (mode `0600`) | Parsed in **no-expansion** mode so `$` inside secrets is preserved byte-for-byte |
| Database Providers | `mysql` (MariaDB 11.4+ / MySQL 8+, prod) or `sqlite` (single-host) | Selected explicitly via `DATABASE_PROVIDER` + `DATABASE_URL` |
| UMC Mini-Service Port | `3010` (`127.0.0.1:3010`) | Socket.IO & REST proxied via `/socket.io/umc` and `/api/umc/*` |
| Build Heap | `NODE_OPTIONS="--max-old-space-size=3072"` | Required for `tsc` typecheck and `next build` on 203-model Prisma client |

---

## 2. Environment Configuration (`.env.config`)

Precedence (highest first, shared by `src/lib/load-env.ts`, `server.js`, `scripts/check-env.mjs`, `ecosystem.config.cjs`, and `prisma.release.config.mjs`):
1. Process environment (systemd / PM2 / Docker `-e`)
2. `.env.config.local`
3. `.env.config`
4. Legacy fallback: `.env.local`, `.env` (loaded only if canonical files are absent)

Create `.env.config` from `.env.production.example`:
```bash
umask 077
cp .env.production.example .env.config
chmod 600 .env.config
```

Generate **distinct** 32-byte (64-hex-char) secrets via `openssl rand -hex 32` — **never** reuse secrets across domains:
- `JWT_SECRET` — admin JWT signing (≥32 bytes)
- `SESSION_SECRET` — staff/UCI session HMAC (≥32 bytes; no fallback in production)
- `MFA_ENCRYPTION_KEY` — AES-256-GCM encryption for privileged TOTP secrets (≥32 bytes)
- `INTEGRATION_ENCRYPTION_KEY` — AES-256-GCM encryption for OAuth/integration credentials (≥32 bytes)
- `INTERNAL_SERVICE_SECRET` — internal mini-service & `server-ai-service.ts` auth (≥32 bytes; raw `$` characters are supported)
- `CRON_SECRET` — `/api/cron/*` and `POST /api/health/ready` write probe (≥32 bytes)

Core settings:
- `NODE_ENV=production`
- `PORT=3056`
- `NEXT_PUBLIC_SITE_URL=https://alaminn.info`
- `DATABASE_PROVIDER=mysql` (or `sqlite`)
- `DATABASE_URL=mysql://user:pass@127.0.0.1:3306/alaminn` (or `file:/abs/path/to/custom.db`)
  - **Note:** Query-string options on `mysql://` are intentionally rejected (`src/lib/database-url.ts`). Configure TLS and pooling via env vars: `DATABASE_SSL=true`, `MYSQL_SSL_CA=/path/to/ca.pem`, `DATABASE_POOL_LIMIT=10`, `DATABASE_ACQUIRE_TIMEOUT_MS=10000`.
- `EMAIL_FROM` (required in production) + SMTP/Resend credentials
- `TRUST_PROXY=true` **only** when traffic passes through a trusted reverse proxy that overwrites `X-Real-IP` (defaults to `false`)
- `SUPER_ADMIN_MFA_ENFORCEMENT=required` (default in production; set `warn` temporarily only with a documented rollout window and optional `SUPER_ADMIN_MFA_REQUIRED_AFTER=<ISO-8601>`)
- `REDIS_URL` or `RATE_LIMIT_REDIS_URL` (optional; `redis://` or `rediss://` for multi-instance atomic fixed-window rate limiting via `ioredis`; when configured and unreachable, `consumeCriticalRateLimit` fails closed)

Validate before deploying (never prints secret values):
```bash
NODE_ENV=production npm run env:check
```

---

## 3. Reverse Proxy & TLS

Only expose ports `80` and `443` publicly. Bind the Node app and all mini-services strictly to `127.0.0.1` (Docker: `127.0.0.1:3056:3000`).

Reference configs in this repository:
- **Caddy:** `Caddyfile` (sets `X-Real-IP {remote_host}`, upstream `{$CADDY_UPSTREAM:127.0.0.1:3056}`)
- **Nginx:** `deploy/nginx-alaminn-info.conf` (TLS 1.2/1.3, canonical HTTPS redirect to `https://alaminn.info$request_uri`, `X-Real-IP $remote_addr` on `/`, `/_next/static/`, `/socket.io/umc`, `/api/health`, HSTS/nosniff/XFO repeated in child `location` blocks)
- **OpenLiteSpeed:** `deploy/ols-vhost.conf` (`X-Real-IP $REMOTE_ADDR`, `X-Frame-Options: DENY`)

**Important:** Do **not** override `Content-Security-Policy` at the edge with `'unsafe-inline'` or `'unsafe-eval'`; `src/proxy.ts` emits the per-request nonce-based CSP.

---

## 4. Backup Before Every Release

```bash
# Built-in verified backup script (supports SQLite and MariaDB/MySQL)
node scripts/release-backup.mjs "storage/backups/pre-release-$(date -u +%Y%m%dT%H%M%SZ)" --approved
```
Also back up `.env.config` (encrypted/off-host, `chmod 600`) and verify the backup archive is non-empty and restorable into a scratch database (`BACKUP_VERIFY_DATABASE_URL`). Never skip this step.

---

## 5. Build, Prisma Generation & Migrations

### Option A — Bare-Metal / VPS (PM2)
```bash
# 1. Install exact lockfile dependencies
npm ci --no-audit --no-fund

# 2. Generate Prisma Client for the target provider
node scripts/prisma-generate.mjs generate "${DATABASE_PROVIDER:-mysql}"

# 3. Run database migrations (backward-compatible, no db push!)
npm run db:migrate:release
# (If running SQLite without Prisma CLI schema engine: node scripts/apply-sqlite-migrations.mjs)

# 4. Build standalone Next.js production artifact
NODE_OPTIONS="--max-old-space-size=3072" NODE_ENV=production npm run build

# 5. Reload PM2 cleanly
npm run pm2:reload
pm2 save
```

### Option B — Docker (SQLite or MySQL/MariaDB)
```bash
# Build target-provider runtime and migrator images (default: sqlite; pass mysql for MariaDB)
docker build --build-arg DATABASE_PROVIDER=mysql -t alaminn-info:mysql .
docker build --build-arg DATABASE_PROVIDER=mysql --target migrator -t alaminn-info:mysql-migrator .

# Verify embedded Prisma client provider
docker run --rm --entrypoint sh alaminn-info:mysql \
  -c 'grep -q "provider = \"mysql\"" /app/node_modules/.prisma/client/schema.prisma'

# Run release migrations
docker run --rm --env-file .env.config alaminn-info:mysql-migrator

# Start container bound to loopback only
docker run -d --name alaminn-app --restart unless-stopped \
  -p 127.0.0.1:3056:3000 --env-file .env.config alaminn-info:mysql
```

### Mini-Services (Optional Sidecars)
All mini-services bind to `127.0.0.1` by default, load `.env.config` via `loadEnvConfig()`, reject browser-originated requests, and authenticate via `INTERNAL_SERVICE_SECRET`. Start with `npx tsx index.ts` inside each service directory (or the systemd units under `deploy/`).

---

## 6. Post-Deployment Verification

```bash
# Local readiness & authenticated write probe (rolls back automatically)
curl -fsS http://127.0.0.1:3056/api/health/ready
curl -fsS -X POST -H "Authorization: Bearer ${CRON_SECRET}" http://127.0.0.1:3056/api/health/ready

# Public HTTPS checks
for p in / /api/health/ready /higher-study /english-learning /work-with-me; do
  printf "%-24s %s\n" "$p" "$(curl -sS -o /dev/null -w '%{http_code}' "https://alaminn.info$p")"
done

# Unauthenticated admin route must return 401
test "$(curl -sS -o /dev/null -w '%{http_code}' https://alaminn.info/api/v1/admin/dashboard)" = "401"

# Verify security headers & request-ID sanitization
curl -sS -D - -o /dev/null -H "x-request-id: bad/../../inject" https://alaminn.info/api/health

# Check PM2 status & logs (ensure no startup/DB/secret errors)
pm2 status alaminn-info
pm2 logs alaminn-info --lines 50 --nostream
```

Verify interactively in a browser:
1. Admin login with a `SUPER_ADMIN` or `OWNER` account triggers MFA enrollment/challenge (`admin_mfa_challenge` HttpOnly/Secure/SameSite=Lax cookie).
2. Logout clears both `auth_token` and `alo_session` and invalidates server-side sessions.
3. Spoofing `X-Real-IP` does not bypass rate limits behind the reverse proxy.

---

## 7. Rollback Procedure

1. Switch symlink / checkout back to the previous known-good release tag or commit (`git checkout <prev_sha>` or swap `<APP_DIR>/current` symlink).
2. If a release included a migration that must be reverted, stop the app (`pm2 stop alaminn-info`), restore the pre-release backup (`npx tsx scripts/restore-db.ts` or `gunzip -c backup.sql.gz | mariadb ...`), and verify row counts before restarting.
3. Regenerate Prisma client for the previous commit (`node scripts/prisma-generate.mjs generate "$DATABASE_PROVIDER"`) and reload (`pm2 reload alaminn-info --update-env`).
4. Re-run the Section 6 smoke checks.

---

## 8. Security Incident Response (Quick Checklist)

1. **Emergency AI execution stop:** Toggle emergency stop in Admin → Al Aminn AI Governance (or stop `ai-worker` / `server-ai-service`).
2. **Session compromise:** Rotate `JWT_SECRET` and/or `SESSION_SECRET`, delete rows from `AdminSession` and `StaffSession` (or increment `User.sessionVersion`), and reload `alaminn-info`.
3. **MFA / Integration key compromise:** Rotate `MFA_ENCRYPTION_KEY` / `INTEGRATION_ENCRYPTION_KEY` (re-encrypt existing secrets with the new key; never discard the old key until rotation completes).
4. **Webhook / Cron / Internal secret leak:** Rotate `CRON_SECRET`, `INTERNAL_SERVICE_SECRET`, and Meta webhook secrets; review `AuditLog` and `UciAuditLog` (and export via `audit-worker` `/export?format=csv`).
5. **Preserve evidence:** Snapshot logs (`storage/logs/pm2-*.log`), proxy access logs, and audit tables before cleanup.
