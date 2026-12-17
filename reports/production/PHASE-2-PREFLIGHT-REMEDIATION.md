# ALAMINN — Phase 2 Production Preflight Defect Remediation Report

- **Repository:** `tech360-bd/ALAMINN`
- **Source Baseline (`origin/main`):** `a6c1b5c8059053c7744cf6a2340d4f28041ff645` (PR #173 merged `2026-12-17T03:41:31Z`)
- **Remediation Branch:** `arena/64d18549-alaminn` *(fixed session branch in Arena; fast-forwarded from ancestor `f0a471b` via `git merge --ff-only origin/main` to `a6c1b5c8059053c7744cf6a2340d4f28041ff645` before any edit)*
- **Date:** `2026-12-17`
- **Source Audit Artifacts (preserved verbatim — NOT modified):**
  - `reports/production/ALAMINN-PRODUCTION-READINESS-AUDIT.md` (SHA-256: `b183e052b9278cbe54f9f5413e86b09863f68606b2b5ec20137a6f3d2c2c69ca`)
  - `reports/production/ALAMINN-PRODUCTION-READINESS-AUDIT.json` (SHA-256: `284eafa954662d5b42fc4f210dd1d7217d280aebba686c04467791d652de6aa5`)
- **Scope Boundary:** Repository code, scripts, templates, regression tests, and documentation only. **No** production deployment, **no** changes to Hostinger infrastructure, live databases, live secrets, DNS, SSL, Cloudflare, or PM2 processes, and **no** auto-generation or rotation of production secrets or `MFA_ENCRYPTION_KEY`.
- **Production Readiness Status:** **STILL BLOCKED ON EXTERNAL INFRASTRUCTURE VERIFICATION.** Repository-level preflight blocker `BLK-G-01` (`P2-01`–`P2-06`) is resolved and regression-tested; all external/live blockers (`BLK-A-01`, `BLK-A-02`, `BLK-B-01`, `BLK-C-01`, `BLK-D-01`, `BLK-E-01`, `BLK-F-01`, `BLK-H-01`, `BLK-I-01`, `BLK-J-01`) remain **OPEN** until verified on the real Hostinger VPS, GitHub settings, and live HTTPS/Cloudflare edge.

---

## 1. Summary Matrix (Before / After)

| ID | Title | Before (Phase 1 Audit) | After (Phase 2 Repo) | Live / Infra Status |
|---|---|---|---|---|
| `P2-01` | `EMAIL_FROM` vs `SMTP_FROM` consistency | `FAIL` | `FIXED & TESTED` | `BLOCKED` (`BLK-C-01`, `BLK-J-01`) |
| `P2-02` | Secret placeholder rejection, entropy & reuse | `FAIL` | `FIXED & TESTED` | `BLOCKED` (`BLK-C-01`) |
| `P2-03` | `prisma.release.config.mjs` layered env loading | `FAIL` | `FIXED & TESTED` | `BLOCKED` (`BLK-D-01`) |
| `P2-04` | Network binding & `TRUST_PROXY` defaults | `FAIL` | `FIXED & TESTED` | `BLOCKED` (`BLK-B-01`, `BLK-I-01`) |
| `P2-05` | Backup template, script & restore consistency | `FAIL` | `FIXED & TESTED` | `BLOCKED` (`BLK-D-01`, `BLK-E-01`) |
| `P2-06` | Auxiliary script consistency & A/B/C/D classification | `FAIL` | `FIXED & TESTED` | `BLOCKED` (`BLK-F-01`) |
| Step 8 | Cloudflare & trusted real-client-IP review | `REVIEW` | `HARDENED & DOCUMENTED` | **Infra change required** (`BLK-I-01`) |
| Step 9 | Admin MFA deployment & rollout safety | `REVIEW` | `DOCUMENTED` (fail-closed preserved) | `BLOCKED` (`BLK-H-01`) |

---

## 2. Detailed Defect Remediation Records

### `P2-01` — `EMAIL_FROM` Consistency Across Runtime, Preflight, and Docs
- **Original Audit ID:** `P2-01` (`BLK-G-01`)
- **Root Cause:** `src/lib/env.ts` read only `EMAIL_FROM` and threw `FATAL` if missing in production, whereas `scripts/check-env.mjs` marked `EMAIL_FROM` `required: false` with a `SMTP_FROM` fallback, `src/lib/email/providers.ts` ignored `SMTP_FROM`, `server.js` did not validate `EMAIL_FROM` at startup, and `src/lib/service-reviews/service.ts` listed `SMTP_FROM` as required. An operator could pass `env:check` and crash at runtime when `env()` was invoked.
- **Files Changed:** `src/lib/env.ts`, `src/lib/email/providers.ts`, `src/lib/service-reviews/service.ts`, `scripts/check-env.mjs`, `server.js`, `.env.production.example`, `.env.example`, `.env.config.example`, `docs/PRODUCTION-DEPLOYMENT-GUIDE.md`.
- **Fix Summary:** Standardized **`EMAIL_FROM`** as the single canonical production sender variable (required, trimmed, non-empty, non-placeholder in production across `scripts/check-env.mjs`, `server.js`, and `src/lib/env.ts`). Preserved existing SMTP deployments by supporting **`SMTP_FROM`** as a **deprecated fallback alias** consistently in `src/lib/env.ts`, `src/lib/email/providers.ts`, `scripts/check-env.mjs`, and `server.js`, emitting an explicit deprecation warning whenever `SMTP_FROM` is used in production. Updated `src/lib/service-reviews/service.ts` to reference `EMAIL_FROM`.
- **Regression Tests:** `tests/unit/phase2-preflight-remediation.test.ts` (`P2-01`: missing, whitespace-only, valid `EMAIL_FROM`, placeholder rejection, deprecated `SMTP_FROM` fallback & precedence, `server.js` fail-fast, `service-reviews` / `providers` refs); `tests/lib/env.test.ts` (18 tests); `tests/unit/env-doc-honesty.test.ts` (3 tests).
- **Remaining Infra Dependencies:** Verify live `.env.config` defines `EMAIL_FROM` (and valid SMTP/Resend transport credentials) on Hostinger (`BLK-C-01`).
- **Deployment Implications:** Existing hosts using `SMTP_FROM` continue working with a deprecation warning; hosts with neither (or blank/placeholder values) now fail fast during `env:check` and `server.js` boot instead of mid-request.

### `P2-02` — Secret Placeholder Rejection, Entropy, and Cross-Category Reuse
- **Original Audit ID:** `P2-02` (`BLK-G-01`)
- **Root Cause:** `scripts/check-env.mjs`, `server.js`, and `src/lib/auth/secret.ts` only verified `Buffer.byteLength >= 32`. All six secrets in `.env.production.example` use `"__GENERATE_openssl_rand_hex_32__"` (exact 32 bytes), and `.env.config.example` uses `"<REPLACE_WITH_openssl_rand_hex_32>"` (34 bytes) and `"replace-with-openssl-rand-hex-32"` (32 bytes), all of which bypassed length-only validation, as did `DEV_FALLBACK_SECRET` and identical secrets reused across all six domains.
- **Files Changed:** `scripts/secret-validation.cjs` (new), `scripts/check-env.mjs`, `server.js`, `src/lib/auth/secret.ts`, `src/lib/env.ts`, `Dockerfile`, `docs/PRODUCTION-DEPLOYMENT-GUIDE.md`.
- **Fix Summary:**
  - Added dependency-free `scripts/secret-validation.cjs` (shared by CommonJS `server.js` and ESM `scripts/check-env.mjs`, and copied into both `migrator` and `runner` stages in `Dockerfile`).
  - Rejects `< 32`-byte values, template placeholders (`__*__`, `<*>`, `__GENERATE*`, `CHANGE_ME`, `replace-with-*`, `openssl-rand`, `your-*-secret`, `goes-here`, `placeholder`, `DEV_FALLBACK_SECRET`), and low-entropy/repeated strings (`< 6` distinct chars or repeating `<= 4`-char period) in production.
  - Detects identical secret reuse across the **6 distinct categories** (`JWT_SECRET`, `SESSION_SECRET`, `CRON_SECRET`, `INTEGRATION_ENCRYPTION_KEY`, `MFA_ENCRYPTION_KEY`, `INTERNAL_SERVICE_SECRET`) using in-memory SHA-256 comparison while treating `JWT_SECRET` and `AUTH_SECRET` as aliases of a single category (preserving `.github/workflows/ci.yml` compatibility).
  - Validates `DATABASE_URL` against template placeholders (`__DB_USER__`, `__DB_PASSWORD__`, `__DB_NAME__`, etc.) and MySQL URL query/hash options (`?`/`#`), and checks optional `MFA_ENCRYPTION_KEY_PREVIOUS` when set.
  - Added `isPlaceholderOrDevSecret()` checks to `src/lib/auth/secret.ts` (`resolveAuthSecret`, `resolveStaffSecret`) and `src/lib/env.ts` (plus accurate `Buffer.byteLength` check).
  - Emits only variable/category names and generic reasons — never prints raw secret values or DB credentials.
- **Regression Tests:** `tests/unit/phase2-preflight-remediation.test.ts` (`P2-02`: 10 tests, including exact 32-byte `__GENERATE_openssl_rand_hex_32__`, `<REPLACE_WITH_...>`, `replace-with-...`, `CHANGE_ME`, `your-super-secret-jwt-key-goes-here-1234`, `DEV_FALLBACK_SECRET`, short/repeated secrets, cross-category reuse, `JWT_SECRET`=`AUTH_SECRET` alias allowance, `DATABASE_URL` placeholder & query-option rejection, and non-echo assertions).
- **Direct CLI Evidence:** Running `NODE_ENV=production node scripts/check-env.mjs` against an unmodified copy of `.env.production.example` exited `1` with `9 problem(s) found (2 warning(s))` (6 placeholder secrets, `SECRET_REUSE`, `DATABASE_URL` placeholder, plus 2 bootstrap password warnings) and printed zero secret/password values. Running with 6 distinct `openssl rand -hex 32` values exited `0` (`[env:check] OK`).
- **Remaining Infra Dependencies:** Operator must generate and store 6 distinct `openssl rand -hex 32` secrets on Hostinger (`BLK-C-01`). Container image build could not run in this sandbox (`docker` unavailable; `BLOCKED` locally, verified by GitHub Actions `container` job).
- **Deployment Implications:** Any deployment still carrying placeholder, weak, or reused secrets will be blocked at `env:check` and `server.js` startup. Rotate deliberately — do not overwrite an active `MFA_ENCRYPTION_KEY` without using `MFA_ENCRYPTION_KEY_PREVIOUS`.

### `P2-03` — `prisma.release.config.mjs` Layered Environment Loading
- **Original Audit ID:** `P2-03` (`BLK-G-01`)
- **Root Cause:** `prisma.release.config.mjs` returned early when `DATABASE_URL` was already set and executed `break` after the first existing file in `['.env.config.local', '.env.config', '.env']`. A partial `.env.config.local` (e.g. containing only `SUPER_ADMIN_MFA_ENFORCEMENT` or `DATABASE_PROVIDER`) prevented loading `DATABASE_URL` from `.env.config`, diverging from `src/lib/load-env.ts`, `server.js`, and `scripts/check-env.mjs`.
- **Files Changed:** `prisma.release.config.mjs`, `docs/PRODUCTION-DEPLOYMENT-GUIDE.md`.
- **Fix Summary:** Removed the early return and `break`. Loaded `.env.config.local` followed by `.env.config` without overwriting already-defined keys in `process.env` (preserving `process.env > .env.config.local > .env.config`). Loaded legacy `.env.local` / `.env` **only** when neither canonical file exists (matching `src/lib/load-env.ts`, `server.js`, and `scripts/check-env.mjs` exactly). Preserved strict failure on missing `DATABASE_URL` (no SQLite fallback), `DATABASE_PROVIDER` mismatch rejection, MySQL URL query/hash rejection, and added placeholder rejection for `mysql://`.
- **Regression Tests:** `tests/unit/phase2-preflight-remediation.test.ts` (`P2-03`, all 7 required tests): (1) complete `.env.config.local`, (2) partial `.env.config.local` + `.env.config`, (3) fallback to `.env.config`, (4) fallback to `.env` (plus canonical isolation test), (5) existing `process.env` precedence & provider-conflict detection, (6) missing `DATABASE_URL`, (7) production MySQL enforcement.
- **Remaining Infra Dependencies:** Live `prisma migrate deploy` against Hostinger MariaDB (`BLK-D-01`; Prisma schema engine download egress is blocked in this sandbox).
- **Deployment Implications:** Partial `.env.config.local` override files (such as temporary MFA rollout windows) now work cleanly with `npm run db:migrate:release`.

### `P2-04` — Network Binding & Reverse-Proxy Defaults
- **Original Audit ID:** `P2-04` (`BLK-G-01`)
- **Root Cause:** `ecosystem.config.cjs` hardcoded `HOSTNAME: "0.0.0.0"` and `start-prod.sh` defaulted to `0.0.0.0` (contradicting `docs/PRODUCTION-DEPLOYMENT-GUIDE.md`'s loopback-only contract), `server.js` left `HOSTNAME` unset (letting Next.js standalone default to `0.0.0.0`), `.env.production.example` defaulted `TRUST_PROXY="true"`, and `deploy/ols-vhost.conf` omitted `X-Real-IP` on `/socket.io/umc`.
- **Files Changed:** `ecosystem.config.cjs`, `server.js`, `start-prod.sh`, `.env.production.example`, `.env.example`, `.env.config.example`, `deploy/ols-vhost.conf`, `tests/unit/deploy/provisioning-security.test.ts`, `docs/PRODUCTION-DEPLOYMENT-GUIDE.md`.
- **Fix Summary:** Defaulted `HOSTNAME` to `127.0.0.1` and `PORT` to `3056` across `ecosystem.config.cjs` (respecting explicit env overrides and matching `load-env.ts` canonical env loading), `server.js` (preserving Docker's explicit `ENV HOSTNAME=0.0.0.0 PORT=3000`, and warning on non-loopback binds outside containers), and `start-prod.sh` (with non-loopback warning and `3072 MB` build heap). Changed `.env.production.example` default to `TRUST_PROXY="false"`. Added `X-Real-IP $REMOTE_ADDR` (plus `X-Forwarded-Proto` and `Host`) to `deploy/ols-vhost.conf`'s `context /socket.io/umc`. Documented firewall/proxy requirements for non-loopback binds in Section 3a of the deployment guide.
- **Regression Tests:** `tests/unit/phase2-preflight-remediation.test.ts` (`P2-04`, 2 tests), `tests/unit/deploy/provisioning-security.test.ts` (6 tests, updated `start-prod.sh` assertion from `0.0.0.0` to `127.0.0.1`), `tests/unit/trusted-client-ip.test.ts` (8 tests).
- **Direct Runtime Smoke:** `env -i PATH=... NODE_ENV=production PORT=3158 ... node server.js` (with `HOSTNAME` unset) logged `- Local: http://127.0.0.1:3158` and `- Network: http://127.0.0.1:3158`, returning `{"ready":true}` on `/api/health/ready` and `401` on `/api/v1/admin/dashboard`.
- **Remaining Infra Dependencies:** Verify host reverse proxy connects to `127.0.0.1:3056` (and `127.0.0.1:3010` for UMC) and that public port `3056` is closed in Hostinger/UFW (`BLK-B-01`, `BLK-I-01`).
- **Deployment Implications:** If a deployment runs Nginx/OLS on a *separate* host, it must explicitly set `HOSTNAME` and restrict port `3056` to the proxy IP via firewall.

### `P2-05` — Backup Template, Script, and Restore Consistency
- **Original Audit ID:** `P2-05` (`BLK-G-01`)
- **Root Cause:** `.env.production.example` inaccurately stated `BACKUP_VERIFY_DATABASE_URL` "defaults to DATABASE_URL when unset," whereas `scripts/release-backup.mjs` strictly requires a separate, empty `alaminn_backup_verify_*` database with a distinct restricted user. Additionally, rollback docs did not clearly separate SQLite-only `scripts/restore-db.ts` from MariaDB/MySQL restore, and `release-backup.mjs` combined multiple preflight errors into generic messages.
- **Files Changed:** `scripts/release-backup.mjs`, `scripts/restore-db.ts`, `.env.production.example`, `docs/PRODUCTION-DEPLOYMENT-GUIDE.md`.
- **Fix Summary:** Updated `.env.production.example` to accurately document `BACKUP_VERIFY_DATABASE_URL` (never defaults to `DATABASE_URL`). Preserved **every** existing security invariant in `scripts/release-backup.mjs` (no implicit cwd `.env` loading, `--approved` flag, escaped-underscore `SHOW GRANTS` literal check, no `WITH GRANT OPTION`, emptiness check, atomic non-overwriting `link`, `chmod 0o600`) while adding distinct, credential-masked preflight diagnostics for missing `DATABASE_URL`, missing `--approved`, missing parent directory (`mkdir -p`), missing `BACKUP_VERIFY_DATABASE_URL`, same-DB target, invalid `alaminn_backup_verify_*` prefix, reused DB username, and missing `mariadb`/`mariadb-dump` binaries, plus explicit stage labels separating **backup creation** from **restore verification**. Marked `scripts/restore-db.ts` as **SQLite-ONLY** and expanded Sections 4 and 7 of `docs/PRODUCTION-DEPLOYMENT-GUIDE.md` with scratch-DB SQL, safe no-expansion invocation, fallback `mysqldump` guidance, and `gunzip -c ... | mariadb` restore commands.
- **Regression Tests:** `tests/unit/phase2-preflight-remediation.test.ts` (`P2-05`, 3 tests covering template, all 8 invalid-config/missing-binary paths + no password leak, and `restore-db.ts` header), `tests/integration/cron-scripts.test.ts` (19 tests), `node tests/migrations/sqlite-recovery.mjs` (PASS, 203 tables verified).
- **Remaining Infra Dependencies:** Provision `alaminn_backup_verify_*` scratch DB + restricted user and confirm `mariadb`/`mariadb-dump` on Hostinger (`BLK-D-01`, `BLK-E-01`). Local MariaDB backup/restore is `BLOCKED` (no `mariadb` server/client binaries in sandbox; covered by CI `mariadb` job).
- **Deployment Implications:** Operators receive clear, actionable preflight messages without losing any safety check or accidentally testing restores against the production database.

### `P2-06` — Auxiliary Script Consistency & Classification (A / B / C / D)
- **Original Audit ID:** `P2-06` (`BLK-G-01`)
- **Root Cause:** Auxiliary scripts drifted from the canonical contract: `deploy/alaminn-info.service` bypassed `server.js` (invoking `.next/standalone/server.js` directly) and read `.env`; `scripts/verify-production.sh` ran `npm run test` (requiring a live server) without `3072 MB` heap or provider selection; `deploy/deploy-release.sh`, `deploy/rollback.sh`, and `deploy/healthcheck.sh` probed stale port `3076`; `deploy/ecosystem.pm2.cjs` referenced `app alaminn`; and legacy Bun/cPanel/SQLite scripts lacked deprecation labels.
- **Files Changed:** `deploy/alaminn-info.service`, `scripts/verify-production.sh`, `deploy/ecosystem.pm2.cjs`, `start-prod.sh`, `deploy/{deploy-release,rollback,healthcheck,deploy,install,backup-sqlite,restore-sqlite,verify-backup}.sh`, `deploy/cpanel/{redeploy,setup-cpanel}.sh`, `scripts/install-server.sh`, `docs/PRODUCTION-DEPLOYMENT-GUIDE.md`.
- **Fix Summary:** Updated `deploy/alaminn-info.service` to invoke `server.js` and reference `.env.config` (`127.0.0.1:3056`); updated `scripts/verify-production.sh` to check `.nvmrc` (`22.22.3`), set `NODE_OPTIONS="--max-old-space-size=3072"`, generate Prisma client via `scripts/prisma-generate.mjs` (default `mysql`), run `db:schema:check`, `lint`, `typecheck`, `test:unit` (never live-server `npm run test`), `NODE_ENV=production npm run build`, and verify the embedded standalone Prisma provider; updated stale port `3076` → `3056` in `deploy-release.sh`, `rollback.sh`, and `healthcheck.sh`; fixed `deploy/ecosystem.pm2.cjs` header (`alaminn-info`); retained legacy scripts and marked them with explicit `DEPRECATED / LEGACY`, `SQLite-ONLY`, or `LEGACY / INCOMPLETE` header banners pointing to `docs/PRODUCTION-DEPLOYMENT-GUIDE.md`.
- **Full Script Classification Table:**

| Category | Scripts / Files | Notes |
|---|---|---|
| **A — Active Production** | `server.js`, `ecosystem.config.cjs`, `deploy/ecosystem.pm2.cjs`, `prisma.release.config.mjs`, `scripts/check-env.mjs`, `scripts/secret-validation.cjs`, `scripts/prisma-generate.mjs`, `scripts/release-backup.mjs`, `scripts/database-catalog.mjs`, `scripts/backup-retention.mjs`, `scripts/verify-production.sh`, `scripts/apply-sqlite-migrations.mjs` (SQLite), `scripts/restore-db.ts` (SQLite-only rehearsal), `deploy/cron/{run-cron.sh,backup.sh,alaminn.crontab}`, `deploy/alaminn-info.service` (alt systemd), `deploy/alaminn-umc.service`, `deploy/{nginx-alaminn-info,ols-vhost}.conf`, `deploy/mariadb-init.sql`, `deploy/{rollback,healthcheck}.sh` | Aligned with Node `22.22.3`, port `3056`, loopback bind, `3072 MB` heap, explicit provider selection, and `.env.config`. (`deploy/cron/{backup.sh,run-cron.sh,alaminn.crontab}` retain `shared/.env` default for `tests/integration/cron-scripts.test.ts` compatibility; pass `ALAMINN_ENV_FILE` in crontab.) |
| **B — CI / Testing Only** | `tests/fixtures/*`, `tests/migrations/*`, `scripts/security-tests.ts`, `prisma.config.ts`, `prisma.config.mysql.ts`, `deploy/tailscale-test.sh` | Disposable-DB / migration / security / connectivity tooling only. |
| **C — Legacy / Deprecated (Retained)** | `start-prod.sh`, `deploy/deploy.sh`, `deploy/install.sh`, `deploy/cpanel/redeploy.sh`, `deploy/cpanel/setup-cpanel.sh`, `scripts/install-server.sh`, `deploy/backup-sqlite.sh`, `deploy/restore-sqlite.sh`, `deploy/verify-backup.sh`, `remote-setup.sh` | Retained for compatibility; explicitly marked deprecated/legacy or SQLite-only. Do not use for canonical Hostinger MySQL PM2 deploys. |
| **D — Unsafe / Incomplete** | `deploy/deploy-release.sh` | Lacks backup, `prisma generate`, migrations, `env:check`, and `3072 MB` heap. Health port corrected `3076` → `3056` and prominent warning header added so it is not run blindly against production. |

- **Regression Tests:** `tests/unit/phase2-preflight-remediation.test.ts` (`P2-06`, 1 test), `bash -n` on all shell scripts, `node --check` on all edited JS/MJS/CJS scripts.
- **Deployment Implications:** Avoids accidental `server.js` bypass under systemd, avoids OOM in `verify-production.sh`, and removes stale port `3076` health probes.

---

## 3. Cloudflare & Rate-Limiting Review (Step 8)

- **Codebase Findings:**
  - `src/lib/auth/ratelimit.ts` fails closed by default (`TRUST_PROXY` unset/false → `clientIp()` returns `"unknown"`, `rateLimitKey()` keys by coarse UA/Accept-Language/Sec-CH-UA hash) and reads **only** `X-Real-IP` when `TRUST_PROXY=true`.
  - `src/lib/security/rate-limit-distributed.ts` supports atomic Redis/Valkey fixed-window counters via `RATE_LIMIT_REDIS_URL` or `REDIS_URL` (`ioredis`, Lua script) and fails closed (`allowed: false, degraded: true`) in `consumeCriticalRateLimit` when Redis is configured and unreachable. Preserved untouched.
  - `tests/unit/trusted-client-ip.test.ts` enforces via AST that `src/` never reads `x-forwarded-for` directly and that `Caddyfile`, `deploy/nginx-alaminn-info.conf`, and `deploy/ols-vhost.conf` set `X-Real-IP` from the peer socket address.
- **Repository Changes Made:**
  - `src/lib/auth/ratelimit.ts`: `normalizeProxyIpHeaders()` now also strips `cf-connecting-ip`, `true-client-ip`, and `forwarded` so no downstream handler can ever consume an unauthenticated CDN header.
  - `deploy/nginx-alaminn-info.conf` & `deploy/ols-vhost.conf`: added documented Cloudflare real-IP configuration comments and explicit origin-firewalling warnings; added `X-Real-IP $REMOTE_ADDR` to OLS `/socket.io/umc`.
  - `docs/PRODUCTION-DEPLOYMENT-GUIDE.md` (Section 3b): full architectural steps.
- **Required Infrastructure Changes (NOT fixed by app code alone):**
  1. Restrict inbound origin TCP `80`/`443` (Hostinger firewall / UFW) strictly to published Cloudflare IPv4/IPv6 CIDR ranges (or use Cloudflare Authenticated Origin Pulls / Cloudflare Tunnel) so attackers cannot bypass Cloudflare and spoof `CF-Connecting-IP`.
  2. Configure `ngx_http_realip_module` (`set_real_ip_from <cidr>;`, `real_ip_header CF-Connecting-IP;`, `real_ip_recursive on;`) in Nginx — or `useIpInProxyHeader 2` ("Trusted IP Only") + Cloudflare CIDRs with trailing `T` in OpenLiteSpeed — kept refreshed from Cloudflare's official lists.
  3. Enable `TRUST_PROXY=true` in `.env.config` **only after** steps 1 and 2 are verified.

---

## 4. Admin MFA Rollout Safety (Step 9)

- **Codebase Findings:**
  - `src/lib/auth/mfa-policy.ts` defaults to `required` in production for `SUPER_ADMIN` and `OWNER`, allowing `warn` only on explicit `SUPER_ADMIN_MFA_ENFORCEMENT=warn` (with optional `SUPER_ADMIN_MFA_REQUIRED_AFTER` ISO-8601 deadline; malformed deadlines fail closed to `required`).
  - Migration `20261212213000_admin_mfa_totp` sets `mfaEnabled DEFAULT 0`.
  - `src/app/api/v1/auth/login/route.ts` returns `403 mfa_enrollment_required` when an unenrolled privileged user lacks a legacy `Setting` row `mfa_totp:admin:<id>`, and `503` when `MFA_ENCRYPTION_KEY` fails to decrypt an existing TOTP secret.
  - `src/lib/auth/mfa.ts` supports `MFA_ENCRYPTION_KEY_PREVIOUS` for zero-downtime key rotation (AES-256-GCM versioned `v2:`, domain-separated `v2d:`, read-only legacy `v1`).
- **Action Taken:** Preserved all fail-closed MFA enforcement and crypto code untouched (no weakening, no auto-rotation). Documented the read-only pre-deploy SQL audit, all three lockout/failure conditions, and the safe time-boxed `warn` + `SUPER_ADMIN_MFA_REQUIRED_AFTER` rollout sequence in `docs/PRODUCTION-DEPLOYMENT-GUIDE.md` (Section 5b).

---

## 5. Verification Results (Step 10) vs. Baseline (`a6c1b5c8` / `f0a471b`)

| Check | Command | Baseline (`f0a471b`) | Phase 2 Result | Delta / Notes |
|---|---|---|---|---|
| Shell & JS syntax | `bash -n ... && node --check ...` | N/A | **PASS** (`rc=0`) | 0 errors |
| Prisma schema (SQLite) | `npm run db:validate` | PASS | **PASS** (`rc=0`) | Unchanged |
| Prisma schema (MySQL) | `npm run db:validate -- mysql` | PASS | **PASS** (`rc=0`) | Unchanged |
| Schema parity | `npm run db:schema:check` | PASS (14/14) | **PASS** (2 files, 14/14 tests) | Unchanged |
| Production dep audit | `npm run audit:prod` | PASS (0/0/0/0) | **PASS** (0 critical, 0 high, 0 moderate, 0 low) | Unchanged |
| TypeScript | `NODE_OPTIONS="--max-old-space-size=3072" npm run typecheck` | PASS (0 err) | **PASS** (0 errors) | 0 new errors |
| ESLint | `npm run lint` (+ targeted on edited test file) | PASS (0 err, 62 warn) | **PASS** (0 errors, 62 warnings) | **0 new warnings** |
| Unit & integration | `npm run test:unit` (+ targeted re-run of `env-doc-honesty.test.ts` after syncing `.env.example` & `.env.config.example`) | 192/192 files (1,816/1,816) | **PASS** (193/193 files, 1,846/1,846 tests) | +1 file, +30 Phase 2 regression tests |
| Phase 2 regressions | `npx vitest run tests/unit/phase2-preflight-remediation.test.ts` | N/A | **PASS** (30/30 tests) | New |
| SQLite recovery | `node tests/migrations/sqlite-recovery.mjs` | PASS | **PASS** (203 tables verified) | Unchanged |
| Disposable API + security | `NODE_OPTIONS="--max-old-space-size=3072" npm run test:disposable` | 13/13 (96/96), security 22/22 | **PASS** (`tests/api` 13/13, 96/96; `security:test` 22/22, 0 FAIL) | Unchanged |
| Env check (valid & template) | `npm run env:check` (6 random secrets vs raw `.env.production.example`) | Accepted placeholders | **PASS** (valid `rc=0`; raw template `rc=1`, 9 problems, 2 warnings, 0 values leaked) | Fixed (`P2-02`) |
| Production build | `NODE_OPTIONS="--max-old-space-size=3072" NODE_ENV=production DATABASE_PROVIDER=sqlite DATABASE_URL=file:<tmp> JWT_SECRET=<rand> EMAIL_FROM=ci@example.invalid NEXT_PUBLIC_SITE_URL=https://alaminn.info npm run build` | PASS | **PASS** (`rc=0`, 2 pre-existing warnings: `next.config.ts` Cache-Control & `prisma-adapter.ts:76` `caPath` tracing) | Note: running `NODE_ENV=production npm run build` *without* `DATABASE_URL` correctly fails closed (`DATABASE_URL is required in production`). **0 new warnings.** |
| Standalone smoke | `env -i ... NODE_ENV=production PORT=3158 node server.js` (no `HOSTNAME`) | PASS | **PASS** (bound `127.0.0.1:3158`, `/api/health/ready` `{"ready":true}`, `/api/v1/admin/dashboard` `401`) | Confirms loopback default (`P2-04`) |
| Live MariaDB / `mariadb-dump` | `scripts/release-backup.mjs` (MySQL mode) | `BLOCKED` | **`BLOCKED`** | No `mariadb`/`mariadb-dump` server/client binaries in sandbox (exercised by GitHub Actions `mariadb` job on PR). |
| Prisma `migrate deploy` | `npm run db:migrate:release` | `BLOCKED` | **`BLOCKED`** | Sandbox TLS disconnect to `binaries.prisma.sh` + no live MariaDB. |
| Docker image build | `docker build ...` | `BLOCKED` | **`BLOCKED`** | No `docker` binary in sandbox (exercised by GitHub Actions `container` job on PR). |
| Playwright E2E / live Hostinger | Public HTTPS / SSH / PM2 | `BLOCKED` | **`BLOCKED`** | No Chromium, no Hostinger SSH/origin IP, egress restricted. |

---

## 6. Remaining Blockers & Deferred Items

### Remaining Open External Blockers (unchanged from Phase 1)
- `BLK-A-01`: GitHub branch protection / rules / code-scanning / dependabot alerts (HTTP 403 from sandbox token).
- `BLK-A-02`: Local sandbox vs GitHub Actions / Hostinger environment differences (verify PR CI runs on GitHub).
- `BLK-B-01`: Hostinger VPS SSH access, real origin IP, and absence of an automated deployment workflow.
- `BLK-C-01`: Live `.env.config` / `.env.config.local` provisioning (6 distinct 32-byte secrets, `EMAIL_FROM`, `DATABASE_URL`, `TRUST_PROXY`).
- `BLK-D-01`: Live MySQL/MariaDB server version, grants, and migration state.
- `BLK-E-01`: Verified recoverable off-host backups of all 6 asset groups (DB, `.env.config*`, media/uploads, proxy/TLS configs, PM2/crontab, release SHA).
- `BLK-F-01`: Hostinger OS, Node `22.22.3`, RAM/swap, `mariadb-dump`, PM2, and Nginx/OLS runtime audit.
- `BLK-H-01`: Live `OWNER`/`SUPER_ADMIN` MFA enrollment status & `MFA_ENCRYPTION_KEY` readiness.
- `BLK-I-01`: Live reverse proxy, TLS, Hostinger/UFW firewall, and Cloudflare real-IP + origin-bypass configuration.
- `BLK-J-01`: Live HTTPS endpoint, auth/MFA, logout, and rate-limit verification.

### Deferred Changes & Reasons
- **Changing `deploy/cron/{backup.sh,run-cron.sh,alaminn.crontab}` default from `shared/.env` to `.env.config`:** Deferred because `tests/integration/cron-scripts.test.ts` and existing release-symlink installs write `$APP_DIR/shared/.env`; operators already override cleanly via `ALAMINN_ENV_FILE=<APP_DIR>/.env.config` (documented).
- **Enforcing low-entropy character-diversity checks inside `src/lib/auth/secret.ts` / `src/lib/env.ts`:** Deferred to avoid churning 10+ unrelated existing unit tests passing `"a".repeat(64)` / `"x".repeat(64)` fixtures; `src/lib/auth/secret.ts` and `src/lib/env.ts` reject all placeholder/dev-fallback and `< 32B` values, while `scripts/check-env.mjs` and `server.js` (every production preflight and boot) enforce the full entropy + placeholder + cross-category reuse checks.
- **Deleting legacy scripts (`start-prod.sh`, `deploy/deploy.sh`, `deploy/cpanel/*`, etc.):** Intentionally retained with explicit deprecation headers so existing external workflows are not silently broken.
- **Re-writing `deploy/deploy-release.sh` into a full CI/CD pipeline:** Deferred (out of Phase 2 scope; flagged clearly as Category D — incomplete — with stale health port fixed `3076` → `3056`).
