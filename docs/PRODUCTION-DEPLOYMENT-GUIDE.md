# ALAMINN — Authoritative Production Deployment Guide

This document is the single canonical production operations guide for **alaminn.info** (`tech360-bd/ALAMINN`). It supersedes older notes referencing port `3000`, PM2 app name `alaminn`, `.env` with `$` expansion, or `bun` as the production runtime.

---

## 1. Runtime & Process Contract

| Parameter | Canonical Value | Notes |
|---|---|---|
| Runtime | **Node.js `22.22.3`** (`.nvmrc`) | Primary runtime for app, scripts, and mini-services (`npx tsx`) |
| Entrypoint | `node server.js` | Validates env/secrets & Prisma provider parity, then runs `.next/standalone/server.js` (or `server.standalone.js` in Docker) |
| Production HTTP Bind & Port (VPS) | **`127.0.0.1:3056`** (`HOSTNAME=127.0.0.1`, `PORT=3056`) | Loopback-only by default in `ecosystem.config.cjs`, `server.js`, and `start-prod.sh`. Container sets `HOSTNAME=0.0.0.0 PORT=3000` internally; publish strictly to loopback `127.0.0.1:3056:3000` (or `127.0.0.1:3000:3000`) |
| PM2 Application Name | **`alaminn-info`** (`ecosystem.config.cjs`) | Override via `PM2_APP_NAME` |
| Env Config File | **`.env.config`** (mode `0600`) | Parsed in **no-expansion** mode so `$` inside secrets is preserved byte-for-byte |
| Database Providers | `mysql` (MariaDB 11.4+ / MySQL 8+, prod) or `sqlite` (single-host) | Selected explicitly via `DATABASE_PROVIDER` + `DATABASE_URL` |
| UMC Mini-Service Port | `3010` (`127.0.0.1:3010`) | Socket.IO & REST proxied via `/socket.io/umc` and `/api/umc/*` |
| Build Heap | `NODE_OPTIONS="--max-old-space-size=3072"` | Required for `tsc` typecheck and `next build` on 203-model Prisma client |

---

## 2. Environment Configuration (`.env.config`)

Precedence (highest first, shared identically by `src/lib/load-env.ts`, `server.js`, `scripts/check-env.mjs`, `ecosystem.config.cjs`, and `prisma.release.config.mjs`):
1. Process environment (systemd / PM2 / Docker `-e`)
2. `.env.config.local` (partial override files are merged without overwriting keys already defined, and without blocking `.env.config`)
3. `.env.config`
4. Legacy fallback: `.env.local`, `.env` (loaded **only** if neither `.env.config.local` nor `.env.config` exists)

Create `.env.config` from `.env.production.example`:
```bash
umask 077
cp .env.production.example .env.config
chmod 600 .env.config
```

Generate **distinct** 32-byte (64-hex-char) secrets via `openssl rand -hex 32` — **never** reuse secrets across distinct categories, and never leave template placeholders (`__GENERATE_*`, `<REPLACE_WITH_*>`, `replace-with-*`, `CHANGE_ME`, `DEV_FALLBACK_SECRET`) or low-entropy repeated strings. Both `scripts/check-env.mjs` and `server.js` (via `scripts/secret-validation.cjs`) enforce these checks and cross-category reuse detection in production without ever printing secret values:
- `JWT_SECRET` (or alias `AUTH_SECRET`, treated as the same signing category) — admin JWT signing (≥32 bytes)
- `SESSION_SECRET` — staff/UCI session HMAC (≥32 bytes; no fallback in production)
- `MFA_ENCRYPTION_KEY` — AES-256-GCM encryption for privileged TOTP secrets (≥32 bytes; optional `MFA_ENCRYPTION_KEY_PREVIOUS` for zero-downtime key rotation)
- `INTEGRATION_ENCRYPTION_KEY` — AES-256-GCM encryption for OAuth/integration credentials (≥32 bytes)
- `INTERNAL_SERVICE_SECRET` — internal mini-service & `server-ai-service.ts` auth (≥32 bytes; raw `$` characters are supported)
- `CRON_SECRET` — `/api/cron/*` and `POST /api/health/ready` write probe (≥32 bytes)

Core settings:
- `NODE_ENV=production`
- `HOSTNAME=127.0.0.1` (default loopback-only bind; see Section 3 before overriding to `0.0.0.0` or `::`)
- `PORT=3056`
- `NEXT_PUBLIC_SITE_URL=https://alaminn.info`
- `DATABASE_PROVIDER=mysql` (or `sqlite`)
- `DATABASE_URL=mysql://user:pass@127.0.0.1:3306/alaminn` (or `file:/abs/path/to/custom.db`)
  - **Note:** Query-string/hash options on `mysql://` (e.g. `?ssl=true`) and unreplaced placeholders (`__DB_USER__`, etc.) are intentionally rejected (`src/lib/database-url.ts`, `prisma.release.config.mjs`, `scripts/check-env.mjs`, `server.js`). Configure TLS and pooling via env vars: `DATABASE_SSL=true`, `MYSQL_SSL_CA=/path/to/ca.pem`, `DATABASE_POOL_LIMIT=10`, `DATABASE_ACQUIRE_TIMEOUT_MS=10000`.
- `EMAIL_FROM` (**canonical**, required non-empty in production; `SMTP_FROM` is accepted only as a **deprecated fallback alias** with a warning across `src/lib/env.ts`, `src/lib/email/providers.ts`, `scripts/check-env.mjs`, and `server.js`) + SMTP/Resend credentials
- `TRUST_PROXY=false` (safe default; set `"true"` **only** when traffic passes exclusively through a trusted reverse proxy that unconditionally overwrites `X-Real-IP` — see Section 3b if behind Cloudflare)
- `SUPER_ADMIN_MFA_ENFORCEMENT=required` (default in production; set `warn` temporarily only with a documented rollout window and optional `SUPER_ADMIN_MFA_REQUIRED_AFTER=<ISO-8601>` — see Section 5b)
- `REDIS_URL` or `RATE_LIMIT_REDIS_URL` (optional; `redis://` or `rediss://` for multi-instance atomic fixed-window rate limiting via `ioredis` in `src/lib/security/rate-limit-distributed.ts`; when configured and unreachable, `consumeCriticalRateLimit` fails closed)

Validate before deploying (never prints secret values):
```bash
NODE_ENV=production npm run env:check
```

---

## 3. Reverse Proxy, Network Binding & TLS

Only expose ports `80` and `443` publicly. Bind the Node app (`127.0.0.1:3056`) and all mini-services (`127.0.0.1:3010`, etc.) strictly to loopback (Docker: `127.0.0.1:3056:3000`).

### 3a. Non-Loopback Bind Requirements (Only When Overriding `HOSTNAME`)
`ecosystem.config.cjs`, `server.js`, and `start-prod.sh` all default to `HOSTNAME=127.0.0.1`. Only override `HOSTNAME=0.0.0.0` (or a private interface IP) when a reverse proxy runs on a separate host or inside a container namespace, **and** all of the following are enforced at the host/network layer:
1. Block TCP port `3056` (and UMC port `3010`) from the public internet in UFW / Hostinger firewall; allow only the specific reverse-proxy source IP or private VLAN/Tailscale CIDR.
2. Keep `TRUST_PROXY=false` until the proxy unconditionally overwrites `X-Real-IP`.
3. Never expose `server.js` directly to untrusted clients without TLS termination.

Reference configs in this repository:
- **Caddy:** `Caddyfile` (sets `X-Real-IP {remote_host}`, upstream `{$CADDY_UPSTREAM:127.0.0.1:3056}`)
- **Nginx:** `deploy/nginx-alaminn-info.conf` (TLS 1.2/1.3, canonical HTTPS redirect to `https://alaminn.info$request_uri`, `X-Real-IP $remote_addr` on `/`, `/_next/static/`, `/socket.io/umc`, `/api/health`, HSTS/nosniff/XFO repeated in child `location` blocks)
- **OpenLiteSpeed:** `deploy/ols-vhost.conf` (`X-Real-IP $REMOTE_ADDR` on `/` and `/socket.io/umc`, `X-Frame-Options: DENY`)

**Important:** Do **not** override `Content-Security-Policy` at the edge with `'unsafe-inline'` or `'unsafe-eval'`; `src/proxy.ts` emits the per-request nonce-based CSP.

### 3b. Cloudflare Proxy & Real-Client-IP Rate Limiting (Infrastructure Requirement)
Application code **never** trusts `CF-Connecting-IP`, `True-Client-IP`, `Forwarded`, or `X-Forwarded-For` directly (`src/lib/auth/ratelimit.ts` strips them in `normalizeProxyIpHeaders()` and reads only `X-Real-IP` when `TRUST_PROXY=true`). If `alaminn.info` is proxied through Cloudflare (orange cloud) without proxy-level real-IP restoration, every request appears to originate from Cloudflare Anycast edge IPs and collides in per-IP rate-limit buckets.

**This cannot be solved safely in application code alone** (Node only sees the local `127.0.0.1` hop from Nginx/OLS, not Cloudflare's peer IP). Apply these **infrastructure-level** changes on the origin host in exact order:
1. **Prevent origin bypass first:** Restrict inbound TCP `80`/`443` on the Hostinger firewall / UFW strictly to published Cloudflare IPv4/IPv6 CIDR ranges (`https://www.cloudflare.com/ips-v4` and `/ips-v6`), or use Cloudflare Authenticated Origin Pulls (mTLS) / Cloudflare Tunnel. Confirm direct HTTPS requests to the origin IP are blocked or rejected.
2. **Restore real client IP at the origin reverse proxy only from Cloudflare CIDRs:**
   - **Nginx (`ngx_http_realip_module`):** Maintain `/etc/nginx/conf.d/cloudflare-real-ip.conf` containing `set_real_ip_from <cidr>;` lines refreshed periodically from Cloudflare's official lists, then add:
     ```nginx
     include /etc/nginx/conf.d/cloudflare-real-ip.conf;
     real_ip_header CF-Connecting-IP;
     real_ip_recursive on;
     ```
     Nginx then updates `$remote_addr` strictly for connections arriving from trusted Cloudflare CIDRs and forwards it via `proxy_set_header X-Real-IP $remote_addr;`.
   - **OpenLiteSpeed:** In Server Configuration → General, set **Use Client IP in Header = Trusted IP Only** (`useIpInProxyHeader 2`) and add Cloudflare's IPv4/IPv6 CIDRs with a trailing `T` to Server Configuration → Security → Access Control → Allowed List.
3. **Enable `TRUST_PROXY=true` only after steps 1–2 are verified:** If `REDIS_URL` / `RATE_LIMIT_REDIS_URL` is configured, `consumeCriticalRateLimit` continues to enforce atomic Redis counters and fails closed (`allowed: false, degraded: true`) when Redis is unreachable.

---

## 4. Backup Creation & Restore Verification Before Every Release

Backup **creation** (producing a consistent encrypted/compressed dump) and **restore verification** (re-importing that artifact into an isolated database and verifying table counts, integrity, foreign keys, and schema digest) are **distinct steps**. Never skip either, and **never** test a restore against the live production database.

### 4a. Prerequisites for `scripts/release-backup.mjs` (MySQL / MariaDB)
- `mariadb` and `mariadb-dump` client binaries installed and executable on `PATH` (standard `mysql`/`mysqldump` are **not** silently substituted).
- Destination directory created beforehand (`mkdir -p storage/backups && chmod 700 storage/backups`).
- A **separate, empty** verification database named `alaminn_backup_verify_*` and a **distinct restricted user** whose grant is scoped strictly to that literal schema using **escaped underscores** (in MariaDB, `_` in a `GRANT` is a wildcard) and **without** `WITH GRANT OPTION`:
  ```sql
  -- Run once per verification run (or drop/recreate an empty scratch DB beforehand).
  -- Never point BACKUP_VERIFY_DATABASE_URL at the production DATABASE_URL!
  CREATE DATABASE alaminn_backup_verify_01;
  CREATE USER 'alaminn_verify'@'127.0.0.1' IDENTIFIED BY '<distinct-strong-password>';
  GRANT ALL PRIVILEGES ON `alaminn\_backup\_verify\_01`.* TO 'alaminn_verify'@'127.0.0.1';
  FLUSH PRIVILEGES;
  ```
- **Explicit environment variables:** `scripts/release-backup.mjs` intentionally does **not** auto-load `.env.config` from `cwd` (preventing ambient files from redirecting a backup). Export `DATABASE_URL` and `BACKUP_VERIFY_DATABASE_URL` safely (no `$` expansion), or run via `deploy/cron/backup.sh` with `ALAMINN_ENV_FILE=<APP_DIR>/.env.config ALAMINN_BACKUP_APPROVED=1`.

### 4b. Running the Verified Release Backup
```bash
mkdir -p storage/backups && chmod 700 storage/backups
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

# Safely pass DATABASE_URL & BACKUP_VERIFY_DATABASE_URL without printing or shell-expanding `$`:
node -e '
  const fs = require("node:fs"), cp = require("node:child_process"), dotenv = require("dotenv");
  const parsed = dotenv.parse(fs.readFileSync(".env.config", "utf8"));
  const res = cp.spawnSync(process.execPath, [
    "scripts/release-backup.mjs",
    `storage/backups/pre-release-${process.argv[1]}`,
    "--approved",
  ], {
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      DATABASE_URL: parsed.DATABASE_URL,
      BACKUP_VERIFY_DATABASE_URL: parsed.BACKUP_VERIFY_DATABASE_URL,
    },
  });
  process.exit(res.status ?? 1);
' "$STAMP"
```
This script performs **both** stages in sequence:
1. **Backup creation:** Runs `mariadb-dump --single-transaction --quick --skip-lock-tables --no-tablespaces --hex-blob` (gzip-compressed) — or SQLite online backup API for `file:/...`.
2. **Restore verification:** Verifies scratch grants and emptiness, imports the dump into `alaminn_backup_verify_*`, audits integrity, foreign keys, `User` table presence, and `schemaDigest` against the source, and only then publishes `storage/backups/pre-release-<STAMP>.sql.gz` atomically with mode `0600` (refusing to overwrite an existing artifact).

*Fallback if a host only has `mysqldump`/`mysql` (not `mariadb-dump`/`mariadb`):* Create the dump with `MYSQL_PWD` + `mysqldump --single-transaction --quick --skip-lock-tables --no-tablespaces --hex-blob ... | gzip > backup.sql.gz`, then manually run `gunzip -c backup.sql.gz | mysql ... alaminn_backup_verify_01` and verify table counts — do **not** treat an unverified dump as restore-verified.

Also back up all other production state off-host before every release: `.env.config` / `.env.config.local` (encrypted, `chmod 600`), uploaded media/assets, proxy/TLS configs, PM2 dump & crontab, and `git rev-parse HEAD` of the running release.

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

### 5b. Admin MFA Deployment & First-Rollout Safety (`SUPER_ADMIN` / `OWNER`)
`src/lib/auth/mfa-policy.ts` enforces **`SUPER_ADMIN_MFA_ENFORCEMENT=required` by default in production** and fails closed (any malformed `SUPER_ADMIN_MFA_REQUIRED_AFTER` deadline resolves to `required`). Migration `20261212213000_admin_mfa_totp` adds `mfaEnabled` with `DEFAULT 0`.

**Lockout / failure conditions (never bypass or weaken):**
1. **`403 mfa_enrollment_required`:** A `SUPER_ADMIN` or `OWNER` signs in with `mfaEnabled = 0` and no legacy `Setting` row `mfa_totp:admin:<id>` while enforcement is `required`.
2. **Missing/weak `MFA_ENCRYPTION_KEY`:** Fails closed in production; enrollment and TOTP storage cannot proceed.
3. **`503` (corrupt/unreadable TOTP secret):** `MFA_ENCRYPTION_KEY` does not match an existing encrypted TOTP record (`v2:` / `v2d:` / legacy `v1`). **Never** delete or overwrite `MFA_ENCRYPTION_KEY` when existing MFA rows exist! Use `MFA_ENCRYPTION_KEY_PREVIOUS` for zero-downtime key rotation (`src/lib/auth/mfa.ts`), keep the previous key until every enrolled user has re-encrypted, and never auto-rotate or log TOTP secrets.

**Safe first-deploy sequence (when upgrading existing privileged accounts that have NOT yet enrolled TOTP):**
1. **Audit live MFA state first (read-only; do NOT print secret columns):**
   ```sql
   SELECT u.id, u.email, u.role, u.mfaEnabled,
          CASE WHEN s.`key` IS NOT NULL THEN 1 ELSE 0 END AS hasLegacyTotp
   FROM User u
   LEFT JOIN Setting s ON s.`key` = CONCAT('mfa_totp:admin:', u.id)
   WHERE u.role IN ('OWNER', 'SUPER_ADMIN');
   ```
2. **If ALL `OWNER`/`SUPER_ADMIN` accounts already have `mfaEnabled = 1` (or `hasLegacyTotp = 1`)** AND the matching `MFA_ENCRYPTION_KEY` is in place: keep `SUPER_ADMIN_MFA_ENFORCEMENT=required` (default) and deploy directly.
3. **If ANY `OWNER`/`SUPER_ADMIN` has `mfaEnabled = 0` AND `hasLegacyTotp = 0`:**
   - Set a **short, time-boxed** enrollment window in `.env.config.local`:
     ```bash
     SUPER_ADMIN_MFA_ENFORCEMENT="warn"
     SUPER_ADMIN_MFA_REQUIRED_AFTER="2026-12-20T00:00:00Z"  # valid ISO-8601 UTC deadline (e.g. +24h to +72h)
     ```
   - Ensure `MFA_ENCRYPTION_KEY` (≥32 bytes, distinct) is set **before** starting the app and backed up off-host (encrypted).
   - Deploy/reload, immediately have every `OWNER` and `SUPER_ADMIN` sign in, enroll TOTP via Admin → Security / MFA (`/api/v1/auth/mfa/setup` + `confirm`), and securely store recovery codes.
   - Re-run the read-only SQL check above to confirm every privileged account shows `mfaEnabled = 1` (or `hasLegacyTotp = 1` and active).
   - Remove the temporary `warn` override (restore `SUPER_ADMIN_MFA_ENFORCEMENT=required` and remove `SUPER_ADMIN_MFA_REQUIRED_AFTER`), reload PM2, and confirm login prompts for the TOTP challenge.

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
2. If a release included a migration that must be reverted, stop the app (`pm2 stop alaminn-info`), restore the pre-release backup into the matching engine, and verify row counts before restarting:
   - **MySQL / MariaDB (production):**
     ```bash
     # Pass password via MYSQL_PWD prompt (never on the command line or in shell history):
     read -rsp "MariaDB password: " MYSQL_PWD; echo
     export MYSQL_PWD
     gunzip -c storage/backups/pre-release-<STAMP>.sql.gz | mariadb -h 127.0.0.1 -P 3306 -u <db_user> <db_name>
     unset MYSQL_PWD
     ```
   - **SQLite (single-host ONLY):**
     ```bash
     npx --no-install tsx scripts/restore-db.ts storage/backups/pre-release-<STAMP>.sqlite
     # Rehearses into an isolated temp file; swap over the target DB only after verifying table counts.
     ```
     *(Do **not** run `scripts/restore-db.ts` on `.sql.gz` MySQL/MariaDB backups.)*
3. Regenerate Prisma client for the previous commit (`node scripts/prisma-generate.mjs generate "$DATABASE_PROVIDER"`) and reload (`pm2 reload alaminn-info --update-env`).
4. Re-run the Section 6 smoke checks.

---

## 8. Security Incident Response (Quick Checklist)

1. **Emergency AI execution stop:** Toggle emergency stop in Admin → Al Aminn AI Governance (or stop `ai-worker` / `server-ai-service`).
2. **Session compromise:** Rotate `JWT_SECRET` and/or `SESSION_SECRET`, delete rows from `AdminSession` and `StaffSession` (or increment `User.sessionVersion`), and reload `alaminn-info`.
3. **MFA / Integration key compromise:** Rotate `MFA_ENCRYPTION_KEY` using `MFA_ENCRYPTION_KEY_PREVIOUS` for zero-downtime decryption (`src/lib/auth/mfa.ts`) and rotate `INTEGRATION_ENCRYPTION_KEY` (re-encrypt existing secrets with the new key; never discard the old key until rotation completes).
4. **Webhook / Cron / Internal secret leak:** Rotate `CRON_SECRET`, `INTERNAL_SERVICE_SECRET`, and Meta webhook secrets; review `AuditLog` and `UciAuditLog` (and export via `audit-worker` `/export?format=csv`).
5. **Preserve evidence:** Snapshot logs (`storage/logs/pm2-*.log`), proxy access logs, and audit tables before cleanup.

---

## 9. Production Script Classification (A / B / C / D)

| Category | Meaning | Scripts / Configs |
|---|---|---|
| **A — Active Production** | Supported, aligned with Node `22.22.3`, MySQL/SQLite explicit selection, port `3056`, loopback bind, `3072 MB` build heap, and `.env.config` | `server.js`, `ecosystem.config.cjs`, `deploy/ecosystem.pm2.cjs`, `prisma.release.config.mjs`, `scripts/check-env.mjs`, `scripts/secret-validation.cjs`, `scripts/prisma-generate.mjs`, `scripts/release-backup.mjs`, `scripts/database-catalog.mjs`, `scripts/backup-retention.mjs`, `scripts/verify-production.sh`, `scripts/apply-sqlite-migrations.mjs` (SQLite-only), `scripts/restore-db.ts` (SQLite-only isolated rehearsal), `deploy/cron/run-cron.sh`, `deploy/cron/backup.sh`, `deploy/cron/alaminn.crontab`, `deploy/alaminn-info.service` (alternative systemd unit), `deploy/alaminn-umc.service`, `deploy/nginx-alaminn-info.conf`, `deploy/ols-vhost.conf`, `deploy/mariadb-init.sql`, `deploy/rollback.sh` (SSH helper; pair with manual DB check), `deploy/healthcheck.sh` |
| **B — CI / Testing Only** | Disposable-DB / migration / security testing; not for live production | `tests/fixtures/*`, `tests/migrations/*`, `scripts/security-tests.ts`, `prisma.config.ts`, `prisma.config.mysql.ts` (dev/CI schema validation), `deploy/tailscale-test.sh` (connectivity probe) |
| **C — Legacy / Deprecated (Retained)** | Retained for backward compatibility; do **not** use for canonical Hostinger MySQL PM2 deploys | `start-prod.sh` (legacy single-host SQLite launcher; now defaults to `127.0.0.1:3056` + `3072 MB` heap), `deploy/deploy.sh` (Bun + port 3001 + `.env`), `deploy/install.sh` (Bun + port 3001 + `.env`), `deploy/cpanel/redeploy.sh` (cPanel + `bunx`), `deploy/cpanel/setup-cpanel.sh` (cPanel), `scripts/install-server.sh` (legacy server setup), `deploy/backup-sqlite.sh` / `deploy/restore-sqlite.sh` / `deploy/verify-backup.sh` (SQLite-only), `remote-setup.sh` (provisioning helper; use guide for canonical releases) |
| **D — Manual SSH Release Helper** | Not the canonical automated pipeline; run only after reviewing the target release and confirming the remote `.env.config` | `deploy/deploy-release.sh` (SSH git-worktree helper; now runs `env:check`, `db:generate`, `db:schema:check`, pre-release backup, `db:migrate:release`, and `3072 MB` build heap before switching `current`; still requires manual supervision and post-deploy verification) |

---

## 10. Production Monitoring and Alerting Checklist

The repository ships health endpoints (`/api/health`, `/api/health/ready`, `/api/health/deep`), `withObservability` instrumentation on critical API routes, a `X-Request-Id` correlation chain (`proxy` → `X-Request-Id` response header → sanitized `logger.ts` JSON), and `/api/cron/backup` freshness monitoring (503 triggers a non-zero `run-cron.sh` exit). **Host-level alert delivery is not defined in this repository**; operators must configure and verify the following before declaring production readiness:

| Signal | Minimum check | Suggested threshold |
| --- | --- | --- |
| Application downtime | HTTPS GET `/api/health/ready` from an external probe | 2 consecutive failures → page operator |
| Disk exhaustion | `df -h /` on the host and backup volume | warn at 85%, alert at 90% (leave ≥20% free for builds + backups) |
| Database connectivity | `/api/health/deep` and read-only DB probe | any connection/authentication failure |
| Backup failures | `/api/cron/backup` status + `.last-success.json` SHA-256 verification | any 503, stale artifact, or checksum mismatch |
| High memory usage | PM2 / OS RSS + OOM kill count | >80% of 3072 MB build heap or repeated OOM kills |
| Repeated process crashes | `pm2 jlist` `restarts` / `unstable_restarts` | ≥2 restarts within 15 minutes |
| Authentication abuse | 429 rate-limit counts on login/MFA/password-reset routes | burst of repeated 429s or 401s per IP/account |

Additional operational notes:
- **Proxy header contract:** `Caddyfile`, `deploy/nginx-alaminn-info.conf`, and `deploy/ols-vhost.conf` explicitly overwrite `X-Forwarded-Host` with the verified host and `X-Forwarded-For` with the peer address. Only enable `TRUST_PROXY=true` after confirming the effective proxy config on the host; otherwise leave `TRUST_PROXY=false`.
- **Health probe logging:** `deploy/nginx-alaminn-info.conf` sets `access_log off` on `/api/health`; keep external uptime-probe logs so request-ID correlation is not lost for health checks.
- **Log redaction:** verify log shippers receive single-line JSON with sanitized `requestId` and `[redacted]` credential values (`src/lib/logger.ts`); never log `.env.config` contents.
- **Least privilege:** restrict the safety-backup directory to mode `700` (env files must remain `600`), and prune old release worktrees, `.next`, and `node_modules` caches to prevent disk exhaustion.
