# Phase C — Production Readiness Verification Report

**Observation window (UTC):** `2026-12-24T17:35:11Z` – `2026-12-24T17:38:30Z`
**Scope:** read-only evidence verification of `tech360-bd/ALAMINN` on branch `arena/8936ace9-alaminn`, Phase B handover, and production-readiness phases C1–C8.
**Authorization boundary:** no deployment, no production restart, no production DB/schema/data modification, no proxy/infra/DNS change, no secret disclosure, no commit/push/PR/merge, no remote workflow trigger. All simulations ran in temporary local directories with mocked `ssh`/`curl` shims.

---

## 1. Executive Summary

Phase B's ten security/quality fixes were independently re-verified in source and are sound at the code level. Local static and mocked evidence supports deployment-script syntax, release ordering, rollback ordering, backup-status integrity, SSRF DNS pinning, logger redaction, CSRF host-chain handling, and MySQL URL normalization.

**However, no production environment was reachable from this sandbox.** The workspace is an isolated E2B container (`e2b.local`, Debian 12, 2 vCPU, 3.8 GiB RAM), not the production host; `https://alaminn.info` failed TLS connect with `curl (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL` on every safe probe (`17:35:23Z`, `17:37:54Z`). Consequently C1, C2, C3, C4, C5, C7, and C8 are **BLOCKED**, and C6 is **PASS (static + mocked only)** with production behavior **BLOCKED**.

In addition, static inspection of the checked-in reverse-proxy config combined with an isolated local reproduction uncovered a **HIGH** production-integration defect: `deploy/nginx-alaminn-info.conf` and `deploy/ols-vhost.conf` overwrite `X-Real-IP` but **do not overwrite or strip `X-Forwarded-Host`**, while `src/lib/security/csrf.ts` trusts the leftmost `X-Forwarded-Host` whenever `TRUST_PROXY=true`. With that combination, a client-supplied `X-Forwarded-Host` can bypass the `Origin`/`Referer` CSRF check on clients that omit `Sec-Fetch-Site`. Production confirmation of the effective proxy config is BLOCKED; remediation requires a proxy-side change (or keeping `TRUST_PROXY=false` and stripping the header).

**Overall outcome: `INCOMPLETE — EVIDENCE MISSING`.** Required production checks could not be completed; no BLOCKED check has been converted to PASS.

> **Addendum (Section 17):** Operator-provided production terminal outputs captured around `2026-12-24T18:49–19:00Z` were subsequently supplied. Those commands were **not executed by this agent**; their outputs are treated as attributed operator evidence and assessed in Section 17. The overall outcome remains `INCOMPLETE — EVIDENCE MISSING`, and a new HIGH release-blocking finding (C-11: Phase B fixes are not deployed to production) is recorded.

---

## 2. Repository Identity

Exact commands from Section 3 executed at `2026-12-24T17:35:11Z`:

```
pwd                         -> /home/user/ALAMINN
git remote -v               -> origin https://github.com/tech360-bd/ALAMINN.git (fetch/push)
git branch --show-current   -> arena/8936ace9-alaminn
git rev-parse HEAD          -> 5158ed85dcee8266b2e56d308546d49afd0d368c
git log -5 --oneline        -> 5158ed8 Merge pull request #174 from tech360-bd/arena/64d18549-alaminn
git diff --cached --stat    -> (empty)
git status --short          -> 53 modified + 6 untracked
git diff --stat             -> 53 files changed, 868 insertions(+), 248 deletions(-)
```

- Repository: **tech360-bd/ALAMINN** — confirmed.
- Branch: **arena/8936ace9-alaminn** — confirmed; no branch or repo switch.
- Phase B changes present — confirmed (Phase B source/config/script fixes plus regression tests).
- Phase B report exists — `docs/PHASE-B-INDEPENDENT-SECURITY-VERIFICATION.md` (219 lines).
- Working-tree changes preserved — no reset, clean, stash, commit, push, or PR.

Untracked files: `docs/PHASE-B-INDEPENDENT-SECURITY-VERIFICATION.md`, `tests/unit/auth-domain-boundary.test.ts`, `tests/unit/logger-redaction.test.ts`, `tests/unit/phase-b-ssrf-verification.test.ts`, `tests/unit/security-critical-route-guards.test.ts`, `tests/unit/umc-proxy.test.ts` (plus `docs/PHASE-C-PRODUCTION-READINESS-REPORT.md` as the intended new working-tree change from this phase).

---

## 3. Phase B Handover Verification (independent source inspection)

The complete Phase B report was read. Each of the ten fixes was checked directly against the implementation, not the report text.

### B-01 — Pinned outbound requests: **VERIFIED IN SOURCE**

`src/lib/security/ssrf.ts`:
- `resolveSafeConfiguredUrl` (L285) calls `assertSafeOutboundUrl` with `resolveDns: true` and returns `{ url, allowLocal, pinnedAddress }` where `pinnedAddress` is the *exact* validated first DNS record (`{ address, family }`, L268–L275).
- `assertSafeOutboundUrl` requires *every* returned DNS record to be public (`isPublicIpAddress`) or, for loopback opt-in, loopback-only (`isLoopbackIpAddress`); mixed public/private answers are rejected (L256–L265).
- `pinnedHttpRequest` (L351) passes `family: pinned.family` and `lookup: (_host, _opts, cb) => cb(null, pinned.address, pinned.family)` into `httpRequest`/`httpsRequest`, with `agent: false` (L402–L406): exact validated IP used for the socket, no connection-pool reuse, no second lookup.
- TLS hostname verification preserved: `targetUrl` keeps the original hostname; `servername: cleanHost` is set for HTTPS non-IP literals (L404); no `rejectUnauthorized: false`.
- Redirects rejected by default: `(options.rejectRedirects ?? true) && status >= 300 && status < 400` → `SSRF_REDIRECT_BLOCKED` (L414); `pinnedConfiguredRequest` sets `rejectRedirects: rest.rejectRedirects ?? true` (L503). No redirect following → no credential forwarding to another destination.
- Body-size limit: `maxResponseBytes` default 1 MiB; checks `content-length` and enforces streaming byte count → `RESPONSE_TOO_LARGE` (L427–L449).
- Timeouts: `AbortSignal.timeout(timeoutMs)` (default 10 s) combined with caller signal via `AbortSignal.any` (L355–L357); DNS validation uses `AbortSignal.timeout(5_000)` by default in `resolveSafeConfiguredUrl`.
- IPv4/IPv6: `BlockList` covers IPv4 private/loopback/link-local/CGNAT/multicast/reserved and IPv6 ULA/link-local/multicast/Teredo/6to4/NAT64/mapped ranges; `extractEmbeddedIpv4` handles mapped IPv6; `family` propagated to `lookup`.
- No fallback to unpinned `fetch`: all six configured-URL call sites use `pinnedConfiguredRequest` — `src/lib/ai/free-router.ts:380`, `src/lib/ai/ollama-cloud.ts:143` and `:354`, `src/app/api/v1/admin/seo-dashboard/route.ts:15`, `src/app/api/v1/admin/seo/keyword-check/route.ts:35`, `src/app/api/umc/[...path]/route.ts:97`.
- Test-only hook `__ALAMINN_TEST_SSRF_FETCH__` (L361) is gated on `NODE_ENV === "test"`; unreachable in dev/production (logged as C-09).

**Independent residual observation (C-08, not a Phase B regression):** `src/lib/ai/free-router.ts` retains unpinned `fetch` at L500 (`callZaiProvider`, fixed official Z.AI base URL — `validateProviderBaseUrl` disallows custom `zai` base URLs), and at L1303 / L1354 / L1385 for embeddings and speech-to-text where `cfg.baseUrl` can be a DB-overridden public HTTPS host (`src/lib/ai/free-providers.ts:881–901`). These are outside the six Phase B configured-URL call sites; documented in the risk register, no source change made.

### B-02 — Logger redaction: **VERIFIED IN SOURCE**
`src/lib/logger.ts`: `safeRequestId = requestId ? safeLogText(requestId, 120) : null` (L124); production payload sets `payload.requestId = safeRequestId` (L143) with **no** raw overwrite; `SENSITIVE_KEY_RE` (L71–L72) covers secret/password/token/api-key/authorization/credential/private-key/session/cookie/bearer/signature/signing/dsn/connection-string/database-url/db-url/redis-url/totp/recovery-code; `safeMeta` and `safeJson` objects use `Object.create(null)` (L103, L128); depth 6 / entries 100 / string 1024 / stack 4096 / message 2048 bounds; `Error` objects serialized through `safeLogText`.

### B-03 — CSRF: **VERIFIED IN SOURCE (with production-proxy integration finding C-01)**
`src/lib/security/csrf.ts`: `VALID_HOST` regex (L57); `addFirstHost` takes only `value.split(",")[0]` for `x-forwarded-host` (L72–L75); `trustProxyEnabled()` accepts only `true`/`1` (L78–L81); `allowedRequestHosts` gates forwarded host on that flag (L97–L99). See Section 5 for the proxy-config mismatch.

### B-04 — Database URL: **VERIFIED IN SOURCE**
`src/lib/database-url.ts`: `MYSQL_SCHEMES` accepts `mysql:`/`mysqls:` (L3); allowlisted adapter options (L11–L24); `mysqls://` rejects SSL-disable options (L34–L42); `toPrismaMysqlUrl` (L107–L124) converts scheme to `mysql:`, strips adapter-only params, and sets `sslaccept=strict` when TLS is required (no custom cert); `migrationDatabaseUrl` applies it for provider `mysql` (L135). `prisma.release.config.mjs` mirrors normalization (L38–L79), rejects placeholders/unknown options/hash, enforces explicit user and database.

### B-05 — Backup integrity: **VERIFIED IN SOURCE**
`src/lib/backup-status.ts`: `hashBackupArtifact` opens with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK` (L92), checks `fstatSync().isFile()` and exact size (L95), streams SHA-256 with one-byte overflow detection (L98–L108); `readBackupFreshness` uses `lstatSync` + `isFile()` (L217–L220), rejects symlinks and non-regular files, and returns `artifact_changed` when the artifact exists but cannot be verified (L228).

### B-06 to B-10 — **VERIFIED IN SOURCE**
- B-06: `deploy/deploy-release.sh:89` copies `${APP_DIR}/current/.env.config` with `install -m 600` before `env:check`, `db:generate`, `db:schema:check` (L95), `npm run build` (L99), `db:backup` (L103), `db:migrate:release` (L107) — build precedes DB mutation.
- B-07/B-08: host syntax validation and `.env.example` / `.env.config.example` byte-identical parity (both 22,710 bytes); `TRUST_PROXY` documents both `X-Real-IP` and `X-Forwarded-Host` overwrite requirement.
- B-09: `ls -1dr` + escaped `\$d` in `deploy/{deploy-release,healthcheck,rollback}.sh` (verified via mocked simulation in Section 9).
- B-10: `docs/PHASE-5-DATABASE.md` updated to 203 models / 35 SQLite / 32 MySQL; independently recounted in Section 7.

---

## 4. C1 — Infrastructure Inventory

**Result: BLOCKED (production); local evidence environment documented below.**

Command output excerpts (`2026-12-24T17:35:11Z`):

```
uname -a        -> Linux e2b.local 6.1.158+ #1 SMP PREEMPT_DYNAMIC ... x86_64 GNU/Linux
cat /etc/os-release -> PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"
nproc / lscpu   -> 2 vCPU, Intel(R) Xeon(R) Processor @ 2.60GHz
free -h         -> total 3.8Gi, used 264Mi, free 3.5Gi, Swap 0B
df -h           -> /dev/root 21G, used 944M, avail 20G, 5%
df -i           -> /dev/root 5714800 inodes, 1% used
node --version  -> v22.22.3
npm --version   -> 10.9.8
ss -ltnp        -> 0.0.0.0:111, *:22, *:49983 (no app/proxy/DB/Redis listeners)
```

| Inventory item | Production value | Evidence / status |
| --- | --- | --- |
| Operating system / kernel | BLOCKED | Sandbox is Debian 12 / `e2b.local`; repo docs target Ubuntu 22.04 LTS (`deploy/deploy.sh:6`, `deploy/nginx-alaminn-info.conf:3`) |
| CPU / RAM / Swap | BLOCKED | Sandbox 2 vCPU / 3.8 GiB / 0 swap; production unknown |
| Disk usage / filesystem | BLOCKED | Sandbox `/dev/root` 21G / 5%; production unknown |
| Node.js / npm | BLOCKED (sandbox v22.22.3 / 10.9.8) | `.nvmrc` requires Node 22.22.3; production runtime not observed |
| Process manager | BLOCKED | `pm2` / `systemctl` not running app here; `deploy/ecosystem.pm2.cjs`, `deploy/alaminn-info.service`, `docs/PRODUCTION-DEPLOYMENT-GUIDE.md:294` document `alaminn-info` |
| Reverse proxy | BLOCKED (config checked in) | `deploy/nginx-alaminn-info.conf`, `deploy/ols-vhost.conf` |
| TLS certificate status | BLOCKED | Config references `/etc/letsencrypt/live/alaminn.info/fullchain.pem`; live TLS connect failed |
| Application process / PID / uptime / restarts | BLOCKED | No application process present in sandbox |
| Application listening ports | BLOCKED | Sandbox has no 3000/3056/3010 listeners; config targets `127.0.0.1:3056` and `:3010` |
| Database connectivity / type | BLOCKED | No MySQL/SQLite/Redis service or production `DATABASE_URL` available |
| Redis availability | BLOCKED | No Redis listener or `REDIS_URL` available |
| Backup locations | BLOCKED | `/var/backups` empty; no production `/var/www/alaminn-info/backups` |
| Current release / symlink / previous release | BLOCKED | No `/var/www/alaminn-info`, `current` symlink, or `releases/` in sandbox |
| Health endpoint | BLOCKED | `https://alaminn.info/api/health` unreachable (Section 10) |
| Error logs | BLOCKED | No production logs accessible |

---

## 5. C2 — Reverse-Proxy Security Verification

**Result: BLOCKED (live production); static checked-in config audit + isolated local reproduction recorded.**

Static audit of `deploy/nginx-alaminn-info.conf` (redacted upstream IP) gives:

| # | Check | Checked-in config evidence | Production confirmation |
| --- | --- | --- | --- |
| 1 | `X-Forwarded-Host` overwritten | **NO** — no `proxy_set_header X-Forwarded-Host` in any location (L89–L146); client value passes through | BLOCKED |
| 2 | Client forwarded headers discarded | Partial: `X-Real-IP $remote_addr` overwrites (L93/L107/L120/L137); `X-Forwarded-For $proxy_add_x_forwarded_for` **appends** client value (L94/L108/L121/L138); `X-Forwarded-Proto $scheme` overwrites (L95/L109/L122/L139); app strips XFF via `normalizeProxyIpHeaders` | BLOCKED |
| 3 | Original `Host` validated | `proxy_set_header Host $host` (L92/L119/L136); server blocks accept `alaminn.info`, `www.alaminn.info`, but the first HTTPS server block is the default server for unknown `Host` (no default-server deny) | BLOCKED |
| 4 | HTTP → HTTPS redirect | `listen 80` → `return 301 https://alaminn.info$request_uri` (L22–L35); `www` → canonical HTTPS 301 (L55–L57) | BLOCKED |
| 5 | TLS configuration | `TLSv1.2 TLSv1.3`, ECDHE AEAD ciphers, `ssl_session_tickets off`, HSTS `max-age=63072000; includeSubDomains; preload` (L44–L53) | BLOCKED |
| 6 | Upstream restricted | `proxy_pass http://[REDACTED-IP]:3056`, UMC socket `:3010` (L90/L104/L117/L134) | BLOCKED |
| 7 | App ports exposed | Config assumes loopback upstream only; cannot verify firewall (`UFW`/Cloudflare origin rules) from sandbox | BLOCKED |
| 8 | Proxy timeouts | `proxy_connect_timeout 30s`, `proxy_send_timeout 300s`, `proxy_read_timeout 300s`; UMC `proxy_read_timeout 75s` (L113, L128–L130); static/health locations omit explicit timeouts (inherit defaults) | BLOCKED |
| 9 | Request-size limits | `client_max_body_size 20m` (L59) | BLOCKED |
| 10 | Header consistency across routes | `/`, `/_next/static/`, `/api/health` set `Host`/`X-Real-IP`/`X-Forwarded-For`/`X-Forwarded-Proto` consistently; `/api/health` has `access_log off` (L140); security headers repeated in child locations | BLOCKED |

**Isolated local reproduction of the `X-Forwarded-Host` CSRF integration risk** (no production requests; `TRUST_PROXY=true`, actual `src/lib/security/csrf.ts` imported via `tsx`):

```
allowed hosts: [ '127.0.0.1:3056', 'evil.example' ]
verdict (no Sec-Fetch-Site, TRUST_PROXY=true): { ok: true, reason: 'same_origin' }
proxy-overwritten verdict: { ok: false, reason: 'origin_mismatch' }
```

Interpretation: when `TRUST_PROXY=true` and the proxy does not overwrite `X-Forwarded-Host`, a client can supply `X-Forwarded-Host: evil.example` plus `Origin: https://evil.example` and pass the CSRF origin check on clients without `Sec-Fetch-Site` (older browsers/webviews). Modern browsers send `Sec-Fetch-Site`, which is checked first (`csrf.ts:129–134`). Live production confirmation is BLOCKED because `https://alaminn.info` is unreachable. No proxy configuration was modified.

Safe header-behavior probes (`Host`, `X-Forwarded-Host`, `X-Forwarded-Proto`, `X-Forwarded-For`, `Origin`, `Referer`) against production were not possible; no production request of any kind succeeded.

---

## 6. C3 — Production Environment and Secrets Verification

**Result: BLOCKED (production); repository-side checks PASS.**

- Expected canonical file: `${APP_DIR}/.env.config` (category `A — Active Production`, `docs/PRODUCTION-DEPLOYMENT-GUIDE.md:294`); precedence `process.env > .env.config.local > .env.config` (`prisma.release.config.mjs:8–12`).
- `.gitignore` excludes `.env.config`, `.env.config.local`, `.env.production`, `.env*.bak*` (L9–L21) — secret files cannot be committed.
- `.env.example` and `.env.config.example` are byte-identical (both 22,710 bytes); no real `.env.config` exists in the sandbox (`ls -la .env*` shows only three `*.example` files).
- `deploy/deploy-release.sh:89` copies `${APP_DIR}/current/.env.config` with mode `600` before preflight; never prints contents.
- Variable names only from `.env.example` (no values printed): 130 documented keys including `DATABASE_URL`, `DATABASE_PROVIDER`, `JWT_SECRET`, `SESSION_SECRET`, `CRON_SECRET`, `INTEGRATION_ENCRYPTION_KEY`, `MFA_ENCRYPTION_KEY`, `INTERNAL_SERVICE_SECRET`, `TRUST_PROXY`, `REDIS_URL`, `RATE_LIMIT_REDIS_URL`, `BACKUP_STATUS_FILE`, `BACKUP_RETENTION_COUNT`, `SMTP_*`, `RESEND_API_KEY`, provider API keys.

| Distinct check | Production status |
| --- | --- |
| File exists at `${APP_DIR}/current/.env.config` | BLOCKED |
| File permissions restrictive (`600`) and owner correct | BLOCKED |
| Required variables present / valid / usable by application | BLOCKED |
| Secrets absent from build output and logs | BLOCKED (source-side redaction verified in B-02; CI gitleaks job configured) |

No secret values were printed, requested, or stored.

---

## 7. C4 — Database and Migration Readiness

**Result: BLOCKED (production DB state); repository inventory independently verified.**

Independent recount (`2026-12-24T17:36Z`):

```
prisma/schema.prisma       models= 203 enums= 0
prisma/schema.mysql.prisma models= 203 enums= 0
sqlite migration_dirs= 35  first=['00000000000000_initial','20261019000000_social_command_center']
                           last =['20261212210000_public_ai_chat_conversations','20261212213000_admin_mfa_totp']
mysql  migration_dirs= 32  first=['00000000000000_initial','20261102000000_integrated_feature_kits']
                           last =['20261212210000_public_ai_chat_conversations','20261212213000_admin_mfa_totp']
non_timestamp_dirs= [] ; missing_migration_sql= [] ; migration_lock.toml provider matches directory
```

Documented inventory **203 / 35 / 32 confirmed**.

Migration content review:
- Destructive-statement scan found 1 active `DROP TABLE "SocialCampaign";` in `prisma/migrations/sqlite/20261102000000_integrated_feature_kits/migration.sql:105`, part of a Prisma SQLite table rebuild that first copies all rows with `INSERT INTO "new_SocialCampaign" ... SELECT ... FROM "SocialCampaign";` (L104) then renames the new table (L106) — no apparent data loss. Remaining `DROP`/`DELETE` matches are rollback comments, not executed DDL. MySQL equivalent has no active `DROP`.
- No missing `migration.sql`, no inconsistent directory names, no mismatched provider lock files.
- Migration name parity differs by design (35 SQLite vs 32 MySQL directories); database-specific differences are expected and covered by CI `mariadb-history` + `sqlite_replay.py` checks.

| Readiness item | Status |
| --- | --- |
| Applied / pending migrations on production DB | **BLOCKED** — no production DB credentials/connectivity |
| Applied migrations missing from source | **BLOCKED** |
| Failed migration history / `_prisma_migrations` state | **BLOCKED** |
| DB version, permissions, connection pool, TLS | **BLOCKED** |
| Prisma client/schema parity against live DB | **BLOCKED** — local `db:schema:check` is not proof of production readiness |

No `prisma migrate deploy`, `migrate reset`, or `db push` was executed against any production database.

---

## 8. C5 — Backup and Disaster Recovery Assessment

**Result: BLOCKED (production artifacts and restore); implementation statically verified.**

- Backup status implementation (`src/lib/backup-status.ts`) enforces chunked SHA-256 `hashBackupArtifact` with `O_NOFOLLOW`, `lstatSync` + regular-file check, exact-size verification, and `artifact_changed` on any hash/size/read failure (Phase B B-05 independently confirmed).
- `deploy/cron/backup.sh`: default `BACKUP_DIR="$APP_DIR/backups"` and `STATUS_FILE="$BACKUP_DIR/.last-success.json"` (L33–L34); requires absolute path, rejects release directories and `.git` (L115, L161–L166); creates directory with `chmod 700` and `assert_private_dir` (L169–L173); retention deletion is opt-in via `BACKUP_RETENTION_COUNT` (L231–L244); status file written mode 600 (`docs/CRON-AND-BACKUP-SCHEDULE.md:135`).
- `.env.example`: `BACKUP_STATUS_FILE=""`, `BACKUP_RETENTION_MAX_AGE_DAYS="30"`.

| Check | Status |
| --- | --- |
| Backup files exist / timestamps / sizes / permissions / symlinks / storage capacity | **BLOCKED** — no production backup directory accessible (`/var/backups` empty in sandbox) |
| SHA-256 checksums available and consistent with metadata | **BLOCKED** (code verified; artifact not available) |
| Retention policy actually configured on production | **BLOCKED** |
| Backup monitoring operational (`/api/cron/backup` 503 alert) | **BLOCKED** (code verified; live endpoint unreachable) |
| Database consistency of backup | **BLOCKED** |
| Restore capability / last verified restore date | **BLOCKED** — docs explicitly state "No approved production restore rehearsal" (`docs/PHASE-5-EVIDENCE.md:53`, `docs/combined/SECURITY-FINDINGS-REMEDIATION.md:28`); no last verified restore date exists |

A backup that exists is not proof of restorability; restore readiness is **BLOCKED**. Isolated rehearsal plan (not executed): provision a separate restricted scratch database, run `scripts/release-backup.mjs "$TMP/verified" --approved` against a disposable fixture, restore into scratch only, and compare table/column/FK parity and row counts via `scripts/database-catalog.mjs` (the same pattern CI's `mariadb-history` job uses on disposable containers).

---

## 9. C6 — Deployment and Rollback Assessment

**Result: PASS (static + isolated mocked simulation only); production behavior BLOCKED.**

Syntax checks (`bash -n`), `2026-12-24T17:36Z`:
```
deploy/healthcheck.sh    OK
deploy/rollback.sh       OK
deploy/deploy-release.sh OK
```

Static audit of `deploy/deploy-release.sh`:
- Git release resolution: `git cat-file -t "${TARGET_SHA}"` local check (L57), `git fetch origin ${TARGET_SHA}` (L72), `git worktree add ${RELEASE_DIR} ${TARGET_SHA}` (L77).
- Environment: copies `${APP_DIR}/current/.env.config` mode 600 before `env:check` (L89, L95); never prints secrets.
- Gates/order: `env:check` → `db:generate` → `db:schema:check` → `npm run build` (3072 MB heap) → `db:backup` → `db:migrate:release` → `ln -sfn '${RELEASE_DIR}' current` → `pm2 reload` → health check with retry → automatic rollback to `${PREVIOUS}` on failure (L95–L150).
- Failure handling: health-check failure triggers `ln -sfn '${RELEASES_DIR}/${PREVIOUS}' current`, reload, and a second health check (L134–L154).

Static audit of `deploy/rollback.sh` / `deploy/healthcheck.sh`:
- Symlink-aware previous release via `readlink -f '${APP_DIR}/current'` and `ls -1dr '${RELEASES_DIR}'/*/` with escaped `\$d` (compatible with `set -u`); missing previous release fails closed with "No previous release available to restore"; `rollback.sh --force` skips confirmation.

Isolated mocked simulation (`2026-12-24T17:37:08Z`, temporary directory + mock `ssh`/`curl`, no production host):
```
❌ HEALTH CHECK FAILED on release: 20260103-000000
Restored release: 20260102-000000
✅ Rollback complete.
active after simulated rollback: 20260102-000000
Current release: 20260102-000000
Previous release: 20260103-000000
🔄 Restoring release: 20260103-000000
active after simulated force-rollback: 20260103-000000
```

**Not production-verified:** real SSH connectivity, `.env.config` presence/permissions on the host, DB backup/migration execution, PM2/systemd reload, and DB schema compatibility when rolling back to an older release remain BLOCKED. `docs/PRODUCTION-DEPLOYMENT-GUIDE.md:259` explicitly notes pairing rollback with manual DB check.

---

## 10. C7 — Live Application Smoke Tests

**Result: BLOCKED (no reachable production application).**

Safe, non-mutating requests only (`curl -sS -o /dev/null -w 'status=%{http_code} time=%{time_total}s' --max-time 5`):

```
2026-12-24T17:35:23Z HEAD https://alaminn.info/           -> curl: (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL (status=000)
2026-12-24T17:37:54Z GET  https://alaminn.info/           -> curl: (35) SSL_ERROR_SYSCALL status=000 time=0.098s
2026-12-24T17:37:54Z GET  https://alaminn.info/api/health -> curl: (35) SSL_ERROR_SYSCALL status=000 time=0.047s
2026-12-24T17:37:54Z GET  https://alaminn.info/robots.txt -> curl: (35) SSL_ERROR_SYSCALL status=000 time=0.033s
2026-12-24T17:37:54Z GET  https://alaminn.info/sitemap.xml-> curl: (35) SSL_ERROR_SYSCALL status=000 time=0.032s
```

Result is repeatable (two windows). No status codes, response times, headers, CSP, security headers, SEO metadata, request-ID propagation, or error-rate observations were obtainable from production. No login, record creation, email/SMS, payment, upload, publishing, or third-party integration was attempted.

Local isolated evidence only (not production): Phase B `npm run test:disposable` passed 13 files / 96 integration tests and 22/22 security probes (`CSP nonce`, security headers, CSRF 403/200, cookie flags, 429 rate limiting, 413 payload cap, 0/12 SSRF acceptance) on a disposable local instance.

---

## 11. C8 — Monitoring and Operational Reliability

**Result: BLOCKED (production logs/metrics); static code review + monitoring-gap report.**

Static evidence:
- Request correlation chain: nginx `proxy_set_header X-Request-Id $request_id` (`deploy/nginx-alaminn-info.conf:123`) → `src/proxy.ts:386–414` reads or regenerates `requestId`, sets `x-request-id` on forwarded request and response → `src/lib/logger.ts` includes sanitized `requestId` in single-line JSON.
- Redaction: `logger.ts` `SENSITIVE_KEY_RE` + `safeLogText` + `safeRequestId` (B-02 verified); `src/lib/http/safe-error.ts` error sanitization.
- Health endpoints: `src/app/api/health/route.ts`, `ready/route.ts`, `deep/route.ts`.
- Observability: `src/lib/observability.ts` `withObservability` applied to 8+ routes (`admin/uploads`, `auth/login`, `auth/mfa/challenge`, `higher-study/consultation`, `v1/inquiries`, `meetings/admin` GET+PATCH, `meetings`, `newsletter`).
- Backup monitoring: `/api/cron/backup` returns 503 on unacceptable freshness; `run-cron.sh` exits non-zero (`docs/CRON-AND-BACKUP-SCHEDULE.md:168`).
- `mini-services/health-monitor` exists as a separate service with its own README.

**BLOCKED production metrics:** application logs, error rates, process restart counts, memory/CPU consumption, disk pressure, DB connection errors, Redis errors, and actual cross-system request-ID correlation.

**Monitoring-gap report (static):**
1. No checked-in alerting rules for application downtime, disk exhaustion, database connectivity, high memory usage, repeated process crashes, or authentication abuse.
2. `/api/health` disables access logging (`deploy/nginx-alaminn-info.conf:140`), reducing HTTP-level correlation for health probes.
3. Backup-failure alerting depends on cron exit status; no documentable production alert delivery channel was found in the repository.
4. Observability coverage is partial (8+ instrumented routes out of the full API surface).

---

## 12. Security and Operational Risk Register

Severity key: CRITICAL = immediate security/data-integrity risk; HIGH = serious production/privilege risk; MEDIUM = material operational or security concern; LOW = limited impact; INFORMATIONAL = improvement opportunity.

### C-01 — HIGH — CSRF bypass when `TRUST_PROXY=true` with checked-in proxy configs
- **Affected component:** `deploy/nginx-alaminn-info.conf`, `deploy/ols-vhost.conf`, `src/lib/security/csrf.ts`
- **Evidence:** no `proxy_set_header X-Forwarded-Host` in checked-in proxy configs; `csrf.ts:98` trusts leftmost forwarded host when `TRUST_PROXY=true`.
- **Reproduction (isolated local, actual module):** `TRUST_PROXY=true` + `Host: 127.0.0.1:3056` + `X-Forwarded-Host: evil.example` + `Origin: https://evil.example` → `allowedRequestHosts` includes `evil.example`, `verifySameOrigin` returns `{ ok: true, reason: 'same_origin' }`. With proxy-overwritten `X-Forwarded-Host: alaminn.info` → `{ ok: false, reason: 'origin_mismatch' }`.
- **Root cause:** contract between app (`TRUST_PROXY` trusts forwarded host) and checked-in proxy templates (only `X-Real-IP` overwritten) is not enforced.
- **Production impact:** CSRF origin-check bypass on clients that do not send `Sec-Fetch-Site` (older browsers, embedded webviews) if production `TRUST_PROXY=true`; production effective config unknown (BLOCKED).
- **Recommended remediation:** add `proxy_set_header X-Forwarded-Host $host;` (Nginx) and equivalent OLS header overwrite, plus `proxy_set_header X-Forwarded-Host ""` on the HTTP redirect server if appropriate; alternatively keep `TRUST_PROXY=false` and verify the app strips `X-Forwarded-Host`. Add a preflight check asserting proxy overwrite before enabling `TRUST_PROXY=true`.
- **Production modification required:** YES (proxy configuration and/or environment). **Release-blocking:** YES until confirmed.

### C-02 — HIGH — Production database and migration state unverified
- **Affected component:** production database, `prisma/migrations/{sqlite,mysql}`
- **Evidence:** no production DB connectivity; repository inventory verified (203 models / 35 SQLite / 32 MySQL) but live `_prisma_migrations` state unknown.
- **Reproduction:** attempting read-only inspection is impossible from sandbox; `curl` to `alaminn.info:443` fails `SSL_ERROR_SYSCALL`.
- **Root cause:** sandbox has no production DB credentials or network route (authorization boundary).
- **Production impact:** pending/failed migrations, applied migrations missing from source, or unexpected schema drift could make release fail or corrupt data.
- **Recommended remediation:** authorized read-only DB inspection (`SELECT` on `_prisma_migrations`, version, grants, `migrate status` read-only equivalent) before release.
- **Production modification required:** NO for verification; YES only if drift is found and separately approved. **Release-blocking:** YES.

### C-03 — HIGH — Backup existence, integrity, and restore capability unverified
- **Affected component:** production backup artifacts, `deploy/cron/backup.sh`, `src/lib/backup-status.ts`
- **Evidence:** no production backup dir accessible; `docs/PHASE-5-EVIDENCE.md:53` states "No approved production restore rehearsal"; no last verified restore date.
- **Reproduction:** `/var/backups` empty in sandbox; production paths `/var/www/alaminn-info/backups` absent.
- **Root cause:** no production filesystem access; no documented restore drill.
- **Production impact:** undetected backup failure or unrestorable artifact → unrecoverable data loss.
- **Recommended remediation:** verify artifact listing, permissions, `.last-success.json` SHA-256 via `hashBackupArtifact`, then conduct an isolated recovery rehearsal into scratch storage (never over production).
- **Production modification required:** NO for read-only verification; rehearsal requires separate scratch environment. **Release-blocking:** YES.

### C-04 — HIGH — Production environment and secrets unverified
- **Affected component:** `${APP_DIR}/current/.env.config`, production `process.env`
- **Evidence:** no `.env.config` present in sandbox; `.env.example`/`.env.config.example` byte-identical; `deploy/deploy-release.sh:89` expects `${APP_DIR}/current/.env.config`.
- **Reproduction:** `ls -la .env*` shows only `*.example` files; no production host access.
- **Root cause:** authorization boundary.
- **Production impact:** missing `.env.config` breaks the release copy step (`test -f` fails) or secrets invalid/misconfigured; cannot confirm `TRUST_PROXY`, `DATABASE_PROVIDER`, keys, or permissions.
- **Recommended remediation:** `stat -c '%a %U %G %n'` on `.env.config` and presence-only validation of required variables via `npm run env:check` in the authorized production context (never print values).
- **Production modification required:** NO for verification. **Release-blocking:** YES.

### C-05 — MEDIUM — Live reverse-proxy/TLS behavior unverified; unknown `Host` accepted by default server
- **Affected component:** Nginx/OLS, Cloudflare/origin firewall, TLS cert
- **Evidence:** static config shows TLS 1.2/1.3, HSTS, HTTP→HTTPS 301, 20m body cap, timeouts, loopback upstream; first HTTPS server block has no default-server deny for unknown `Host`; live probe failed `SSL_ERROR_SYSCALL`.
- **Reproduction:** `curl -sS -I --max-time 6 https://alaminn.info/` → `curl: (35)` at `17:35:23Z`.
- **Root cause:** sandbox egress restricted; effective production config unknown.
- **Production impact:** TLS expiry/misconfiguration, exposed app port, incorrect header forwarding, or host-header spoofing cannot be ruled out.
- **Recommended remediation:** read-only inspection of effective nginx config + `openssl s_client` cert dates + firewall rules from an authorized host; add default-server deny for unknown `Host`.
- **Production modification required:** NO for verification; YES if issues found. **Release-blocking:** YES for verification (cannot claim PASS).

### C-06 — MEDIUM — Live application smoke tests and monitoring unreachable
- **Affected component:** production app, health endpoints, logs, alerting
- **Evidence:** 4 safe GET/HEAD probes all `status=000` (`17:37:54Z`); no production logs; no checked-in alert rules.
- **Reproduction:** see Section 10 command output.
- **Root cause:** sandbox egress restricted; no production observability access.
- **Production impact:** no evidence of uptime, 5xx rate, restart count, memory pressure, or alert coverage.
- **Recommended remediation:** run the Section 11 GET-only checklist from an authorized network; verify alert rules for downtime, disk, DB, backup, memory, crashes, auth abuse.
- **Production modification required:** NO for verification; YES for missing alerts. **Release-blocking:** YES for verification.

### C-07 — MEDIUM — Production deployment/rollback behavior unverified
- **Affected component:** `deploy/deploy-release.sh`, `deploy/rollback.sh`, `deploy/healthcheck.sh`
- **Evidence:** `bash -n` PASS; mocked 3-release simulation PASS (Section 9); no production SSH/PM2/DB execution.
- **Reproduction:** isolated mock proves symlink-aware previous-release selection and `set -u` compatibility.
- **Root cause:** no production access by mandate.
- **Production impact:** SSH auth, `.env.config` propagation, Prisma generation, DB backup/migration, and DB compatibility on rollback untested on target.
- **Recommended remediation:** supervised release rehearsal in staging/production-equivalent environment before live deploy; pair rollback with documented manual DB check (`docs/PRODUCTION-DEPLOYMENT-GUIDE.md:259`).
- **Production modification required:** YES for actual deployment (not authorized here). **Release-blocking:** YES for production claim; static/mocked readiness is PASS.

### C-08 — MEDIUM — Unpinned `fetch` for DB-overridden AI provider base URLs (embeddings / speech-to-text)
- **Affected component:** `src/lib/ai/free-router.ts:1303,1354,1385`, `src/lib/ai/free-providers.ts:881–901`
- **Evidence:** `validateProviderBaseUrl` allows arbitrary public HTTPS hosts via DB settings; embeddings/transcription call `fetch` without `pinnedConfiguredRequest`; env keys are withheld for non-official hosts (`SEC-03`, `free-providers.ts:907–916`) but DB-stored keys can be sent.
- **Reproduction:** static code trace (no live provider request sent).
- **Root cause:** Phase B pinning covered the six configured-URL call sites in `runFreeAiRouter`/Ollama/SEO/UMC, not these auxiliary methods.
- **Production impact:** DNS rebinding/redirect exposure for DB-stored AI credentials if an admin configures a hostile public HTTPS base URL; requires DB/admin-level configuration to exploit.
- **Recommended remediation:** route these calls through `pinnedConfiguredRequest` as well (requires source-change authorization).
- **Production modification required:** YES (source change) if accepted as in-scope. **Release-blocking:** NO (admin-configured, env keys protected); track as follow-up.

### C-09 — LOW — Test-only SSRF adapter hook in production module
- **Affected component:** `src/lib/security/ssrf.ts:361–368`
- **Evidence:** `__ALAMINN_TEST_SSRF_FETCH__` global hook guarded by `NODE_ENV === "test"`.
- **Reproduction:** static code inspection.
- **Root cause:** adapter for two legacy `fetch`-spy unit tests.
- **Production impact:** none if `NODE_ENV=production` is correctly set; risk if `NODE_ENV=test` ever reaches production.
- **Recommended remediation:** move the adapter into Vitest setup / mock `pinnedHttpRequest` directly in the two tests.
- **Production modification required:** YES (source cleanup, optional). **Release-blocking:** NO.

### C-10 — INFORMATIONAL — No checked-in production alerting rules
- **Affected component:** monitoring/alerting configuration
- **Evidence:** no alert rule files found; `docs/CRON-AND-BACKUP-SCHEDULE.md:168` documents cron 503 as the only alert trigger; `deploy/nginx-alaminn-info.conf:140` disables `/api/health` access logs.
- **Reproduction:** `find . -maxdepth 3 \( -iname '*alert*' -o -iname '*logrotate*' \)` returned no production alert config.
- **Root cause:** alerting appears to be external/host-managed and undocumented.
- **Production impact:** silent failures possible for downtime, disk exhaustion, DB/Redis errors, crashes, memory pressure, and auth abuse.
- **Recommended remediation:** document and configure host/uptime alerting; consider re-enabling `/api/health` access logging.
- **Production modification required:** YES (infra/alerting, optional). **Release-blocking:** NO.

---

## 13. Evidence for Every PASS

| PASS item | Evidence |
| --- | --- |
| Repository identity & preservation | Section 2 exact git commands (`17:35:11Z`); branch/remote/HEAD/status/diff |
| Phase B handover fixes B-01…B-10 | Section 3 direct source inspection of all 10 implementations and all 6 `pinnedConfiguredRequest` call sites |
| Repository inventory (203 / 35 / 32) | Section 7 Python recount of Prisma schemas, migration dirs, `migration.sql`, `migration_lock.toml` |
| Secret-file exclusion & env template parity | Section 6 `.gitignore` lines 9–21; byte-identical `.env.example` and `.env.config.example` (22,710 bytes each) |
| Deploy/rollback syntax & ordering | Section 9 `bash -n` all 3 scripts; `deploy/deploy-release.sh:57–154` step order |
| Rollback/healthcheck isolated simulation | Section 9 mocked 3-release harness (`17:37:08Z`), output shown verbatim |
| Backup-status & cron code safety | Section 8 `src/lib/backup-status.ts` (`O_NOFOLLOW`, `lstatSync`, SHA-256), `deploy/cron/backup.sh` (`chmod 700`, path guards, opt-in retention) |
| Request-ID correlation & logger redaction (code) | Section 11 `deploy/nginx-alaminn-info.conf:123`, `src/proxy.ts:386–414`, `src/lib/logger.ts:71–143` |
| Checked-in proxy TLS/headers (static only) | Section 5 table citing `deploy/nginx-alaminn-info.conf` line numbers |

---

## 14. Explanation for Every BLOCKED

Every BLOCKED item has the same root constraint: **the sandbox is an isolated E2B agent container, not the production host, and outbound access to `alaminn.info` is blocked (`curl (35) SSL_ERROR_SYSCALL`)**. Phase C explicitly forbids production access/modification and forbids inferring production readiness from local checks.

| Phase | BLOCKED scope | Why |
| --- | --- | --- |
| C1 | All production infrastructure facts | No production host, processes, ports, services, release dirs, or logs observable |
| C2 | Live proxy header behavior, TLS cert status, firewall, live malicious-header probes | No production HTTP(S) route; checked-in config is static evidence only; malicious header testing against production prohibited |
| C3 | `.env.config` existence/permissions, variable presence/validity/usability, build/log secret leakage | No production filesystem or environment access; secrets must never be printed |
| C4 | Live DB version, connectivity, applied/pending/failed migrations, schema drift, grants | No production DB credentials/route; local `db:schema:check` is explicitly not production proof |
| C5 | Backup artifacts, timestamps, sizes, SHA-256, permissions, storage, retention, restore capability, last verified restore | No production backup storage access; docs confirm no approved production restore rehearsal |
| C6 | Production deploy/rollback behavior, DB compatibility on rollback | Static + mocked verification only; no production SSH/PM2/DB execution authorized |
| C7 | All live smoke checks, HTTPS, headers, CSP, SEO, request IDs, 5xx/stack-trace checks | `https://alaminn.info` unreachable on 4 repeatable safe probes |
| C8 | Production logs, error/restart rates, memory/CPU/disk, DB/Redis errors, live correlation | No production observability access |

---

## 15. Required Remediation Actions

Before any production release decision can move above `INCOMPLETE — EVIDENCE MISSING`:

1. **C-01 (HIGH):** reconcile `TRUST_PROXY` with proxy header overwriting — add `X-Forwarded-Host` overwrite in Nginx/OLS or keep `TRUST_PROXY=false` and strip the header; verify effective config on the production host with safe non-mutating requests.
2. **C-02 (HIGH):** authorized read-only production DB/migration inspection (`_prisma_migrations`, version, grants, pending/applied drift).
3. **C-03 (HIGH):** inspect production backup artifacts, permissions, `.last-success.json` SHA-256 integrity, storage capacity; execute a documented isolated restore rehearsal into scratch space and record the last verified restore date.
4. **C-04 (HIGH):** verify `${APP_DIR}/current/.env.config` exists with mode `600`, correct owner, all required variables present/valid, and that the app can use them (presence-only, never print values).
5. **C-05 / C-07 (MEDIUM):** read-only effective proxy/TLS/firewall audit and supervised staging-equivalent deployment/rollback rehearsal including DB rollback compatibility.
6. **C-06 (MEDIUM):** run the Section 11 safe GET-only smoke checklist from an authorized network and record status/timing/headers/timestamps.
7. **C-08 / C-09 / C-10 (MEDIUM/LOW/INFO):** authorize follow-up source cleanup for unpinned auxiliary AI calls and the test-only SSRF hook; document/configure production alerting for downtime, disk, DB, backup, memory, crashes, and authentication abuse.

---

## 16. Final Release Recommendation

**`INCOMPLETE — EVIDENCE MISSING`**

Phase B fixes are present and independently verified in source, and local static/mocked readiness evidence is strong. However, C1, C2, C3, C4, C5, C7, and C8 remain BLOCKED for full production verification, C6 is verified only statically/in isolation, and C-01 is a HIGH confirmed integration defect between the checked-in proxy templates and `TRUST_PROXY` CSRF behavior. Operator-provided production evidence (Section 17) adds partial C1/C3/C4/C7/C8 facts but also reveals **C-11 (HIGH): production `main` at `4aeba32` does not contain any Phase A/B fixes**, plus disk pressure at 90% and divergent local production configs. No BLOCKED check has been converted into PASS, and no production modification, deployment, or restart was performed by this agent.

---

## 17. Addendum — Operator-Provided Production Evidence (attributed, read-only assessment)

**Source:** two terminal transcripts pasted by the operator, captured on `alamin@alo-server-lap:~/alolabs-projects/alaminn.info` around `2026-12-24T18:49–19:00Z` (safety stash timestamp `2026-12-24T18:49:45+00:00`). **These commands were not executed by this agent.** All facts below are attributed to the operator's outputs and cross-checked where possible against local Git objects (`origin/main` = `4aeba32`). No secret values were disclosed in the outputs and none are reproduced here.

### 17.1 Production repository state (operator output §1, §2, §5, §6, §8, §10)

```
git status --short --branch -> ## main...origin/main ; M Caddyfile, M docker-compose.yml,
                               M ecosystem.config.cjs, M src/components/admin/kits/shared.tsx
git log -1 --oneline        -> 4aeba32 (HEAD -> main, origin/main, origin/HEAD)
                               Merge pull request #178 from tech360-bd/dependabot/npm_and_yarn/react-b709b3f8db
git rev-list --left-right --count HEAD...origin/main -> 0 0
git show --stat --oneline HEAD -- prisma/migrations prisma/rls -> (empty: HEAD removed no DB files)
```

Cross-checked locally: `origin/main` in this checkout resolves to `4aeba32d4b1c03e9ed996519f64e7d42ea688f8f`; `git ls-tree -r --name-only origin/main prisma/migrations` contains **32 MySQL + 1 lock** and **35 SQLite + 1 lock**, matching both the operator's `git ls-tree` listing and the independent inventory in Section 7. `prisma/rls` contains no files.

**Critical cross-check:** `origin/main:prisma.release.config.mjs` still has `const mysql = url.startsWith('mysql://');` and `datasource: { url }`; `origin/main:src/lib/security/ssrf.ts` has **0** occurrences of `pinnedConfiguredRequest`; `origin/main:src/lib/logger.ts` still assigns `payload.requestId = requestId`; `origin/main:package.json` still has `"test:coverage": "vitest run --coverage"`. Production is therefore running the **pre-Phase-A/B code**, not this working branch. See new finding **C-11**.

Local production-side preservation (operator output §9, §10): safety backup directory containing `Caddyfile` (713 B, mode 664), `docker-compose.yml` (2.5 K), `ecosystem.config.cjs` (2.9 K), `.env` (15 K, mode 600), `.env.config` (6.9 K, mode 600), `.next` (mode 775); `stash@{0}` "ALAMINN safety backup before GitHub update 2026-12-24T18:49:45+00:00", plus `stash@{1}` and `stash@{2}` retained.

### 17.2 Updated infrastructure facts (operator output "DISK / NODE / PM2 / PORT 3056")

```
df -h /        -> /dev/mapper/ubuntu--vg-ubuntu--lv 98G total, 84G used, 9.9G avail, 90% used
node -v        -> v22.23.5        (package.json engines: ^22.22.3 || ^24.0.0 — compatible)
npm -v         -> 10.9.9
pm2 describe alaminn-info -> status online | restarts 0 | unstable restarts 0 | uptime 10h
                             exec cwd /home/alamin/alolabs-projects/alaminn.info
                             script /usr/bin/npm | node.js version 22.23.5
ss/port 3056   -> LISTEN 127.0.0.1:3056, next-server (v..., pid=1555)
du sizes       -> node_modules 1.7G, .next 1.2G
HTTP checks    -> production HTTP=200 TIME=0.298997s ; local application HTTP=200 TIME=0.053009s
```

Database provider (operator output "DATABASE PROVIDER (NO SECRETS)", no values printed):
```
.env:        DATABASE_URL = SQLITE
.env.config: DATABASE_URL = SQLITE
```
`prisma/schema.prisma:10` declares `provider = "sqlite"`. No `DIRECT_URL` or `PRISMA_DATABASE_URL` printed.

### 17.3 Phase-by-phase reassessment with attributed evidence

| Phase | Revised result | What operator evidence establishes | What remains BLOCKED |
| --- | --- | --- | --- |
| C1 | **BLOCKED** (partial facts) | OS disk 98G/90%, Node 22.23.5, npm 10.9.9, PM2 online/0 restarts/10h uptime, loopback port 3056 pid 1555, 1.7G `node_modules` + 1.2G `.next`, SQLite provider, HTTP 200 0.299 s | Kernel/CPU/RAM/swap, TLS cert status, firewall, proxy identity details, backup dirs, release dirs/symlinks, DB connectivity |
| C2 | **BLOCKED** | Production uses a locally modified `Caddyfile` (713 B backup) — **not** the checked-in Nginx/OLS templates; Caddyfile contents were not provided | C2's 10 header/TLS/proxy checks and C-01 resolution under Caddy's effective config; live malicious-header tests |
| C3 | **BLOCKED** (partial) | `.env` (15 K) and `.env.config` (6.9 K) exist with mode `600`; `DATABASE_URL` scheme = SQLite in both | Presence/validity of required secrets, permissions/owner relative to PM2 user, `.env.config` inheritance by releases, secret leakage into logs/build; Phase B copy fix is **not** on production (C-11) |
| C4 | **BLOCKED** (partial) | SQLite confirmed as runtime provider; all 35 SQLite / 32 MySQL migration files present in HEAD; no DB files removed by HEAD | Applied/pending/failed migrations in the live SQLite DB, schema drift, version, grants, pool settings, destructive-operation impact on live data |
| C5 | **BLOCKED** | — | All production backup artifacts, checksums, permissions, retention, storage headroom, and restore capability / last verified restore date |
| C6 | **PASS (static + mocked only); production BLOCKED** | Production-side safety stash and config backup show disciplined local-change preservation | Production `deploy/deploy-release.sh` on `4aeba32` is the **pre-Phase-B version** (no `.env.config` copy, old `ls -1dt`/`$d` rollback logic) — see C-11; live deploy/rollback untested |
| C7 | **BLOCKED** (partial) | Safe production GET returned HTTP 200 in 0.299 s; local app HTTP 200 in 0.053 s | HTTPS, redirects, static assets, auth/health/SEO/sitemap/robots, CSP & security headers, request-ID propagation, 5xx/stack traces, error rate |
| C8 | **BLOCKED** (partial) | PM2 `online`, `restarts 0`, `unstable restarts 0`, `uptime 10h` | Application logs, error rates, memory/CPU, disk-pressure alerts, DB errors, backup monitoring, live correlation and redaction verification |

### 17.4 Additional risk-register findings (operator-evidence-based)

#### C-11 — HIGH — Phase A/B security and deploy fixes are NOT deployed to production
- **Affected component:** production app at `4aeba32` (`prisma.release.config.mjs`, `src/lib/security/{ssrf,csrf}.ts`, `src/lib/logger.ts`, `src/lib/backup-status.ts`, `deploy/{deploy-release,rollback,healthcheck}.sh`)
- **Evidence:** operator `git log -1` = `4aeba32` (`main...origin/main`, `0 0`); local `origin/main` = `4aeba32`; `git show origin/main:...` confirms absence of `pinnedConfiguredRequest`, raw `requestId` still written, `prisma.release.config.mjs` still `mysql://`-only, `test:coverage` without `tests/api/**` exclusion. Operator's `package.json` output likewise shows the old `test:coverage` script.
- **Reproduction:** `git show origin/main:src/lib/security/ssrf.ts | grep -c pinnedConfiguredRequest` → `0`; `git show origin/main:src/lib/logger.ts | grep payload.requestId` → `if (requestId) payload.requestId = requestId;`.
- **Root cause:** Phase A/B work exists only on branch `arena/8936ace9-alaminn` (working tree at `5158ed8` + uncommitted fixes); it has not been merged to `main` or deployed.
- **Production impact:** production remains exposed to B-01 (DNS-rebinding/redirect SSRF on configured URLs), B-02 (raw request ID log injection/leak), B-03 (CSRF forwarded-host chain), B-04 (`mysqls://` migration failure), B-05 (backup symlink/hash bypass), B-06 (`.env.config` missing in fresh worktree), B-09 (rollback `d: unbound variable` and mtime ordering).
- **Recommended remediation:** reconcile branch `arena/8936ace9-alaminn` onto `origin/main` `4aeba32` **preserving the Dependabot `next ^16.5.3` bump** (working tree currently has `next ^16.5.1`), run all gates, then deploy through the approved release workflow with pre-release backup and staged verification.
- **Production modification required:** YES (release). **Release-blocking:** YES.

#### C-12 — MEDIUM — Production root filesystem at 90% capacity
- **Affected component:** `/dev/mapper/ubuntu--vg-ubuntu--lv` on production host
- **Evidence:** operator `df -h /` → `98G` size, `84G` used, `9.9G` available, `90%` used; `node_modules` 1.7G, `.next` 1.2G; plus safety backup directory and 3 git stashes.
- **Reproduction:** operator `df -h /` output above.
- **Root cause:** accumulated releases, build artifacts, dependencies, backups, and logs on a single 98G LV.
- **Production impact:** `next build` (3072 MB heap), `npm ci`, pre-release database backup, and log writes may fail mid-deploy; risk of leaving symlink/PM2 in a partially updated state.
- **Recommended remediation:** before release, reclaim disk via approved housekeeping (prune old `releases/` worktrees and stale `.next`/`node_modules`, rotate/export old backups, clear `npm` cache) while preserving the safety backup and `stash@{0}`.
- **Production modification required:** YES (housekeeping, authorized). **Release-blocking:** YES until adequate headroom (recommend ≥20G free).

#### C-13 — MEDIUM — Divergent uncommitted production configs and dependency version drift
- **Affected component:** `Caddyfile`, `docker-compose.yml`, `ecosystem.config.cjs`, `src/components/admin/kits/shared.tsx`, `package.json`
- **Evidence:** operator `git status --short --branch` shows 4 modified files; safety backup copies of 3 config files; `git stash@{0..2}`; working branch `package.json` has `"next": "^16.5.1"` while `origin/main` has `"next": "^16.5.3"`.
- **Reproduction:** operator `git status` and local `git diff origin/main -- package.json`.
- **Root cause:** host-local tuning preserved via stash/backup instead of being reconciled into version control.
- **Production impact:** a `git pull`/`git worktree` release on `main` may ignore or conflict with live Caddy/PM2/compose tuning; merging this branch without reconciliation would downgrade the `next` range; C-01's `X-Forwarded-Host` question cannot be answered without reading the modified `Caddyfile`.
- **Recommended remediation:** obtain read-only `git diff -- Caddyfile docker-compose.yml ecosystem.config.cjs src/components/admin/kits/shared.tsx` from the operator; reconcile host-local changes into tracked config or an explicit override layer; rebase this branch onto `origin/main` to keep `next ^16.5.3`.
- **Production modification required:** YES (config reconciliation). **Release-blocking:** YES pending diff review.

#### C-14 — LOW — Safety backup directory is group/world-listable
- **Affected component:** operator-created safety backup directory (`drwxrwxr-x`), containing `.env` and `.env.config` (`-rw-------`, mode 600)
- **Evidence:** operator output §9 `total 48K`, `drwxrwxr-x 3 alamin alamin`, env files mode `600`.
- **Reproduction:** operator `ls -la` output above.
- **Root cause:** default umask on directory creation.
- **Production impact:** file contents remain protected by mode 600; directory listing reveals filenames and sizes only.
- **Recommended remediation:** `chmod 700` on the backup directory as routine hygiene.
- **Production modification required:** YES (optional hygiene). **Release-blocking:** NO.

### 17.5 Scorecard after addendum (unchanged outcomes; partial facts recorded)

| Phase | Requirement | Result |
| --- | --- | --- |
| C1 | Infrastructure inventory | BLOCKED (partial operator facts) |
| C2 | Reverse-proxy security | BLOCKED (Caddyfile not provided) |
| C3 | Environment and secrets | BLOCKED (partial: `.env`/`.env.config` exist mode 600, SQLite) |
| C4 | Database and migrations | BLOCKED (partial: SQLite, migration files intact) |
| C5 | Backup and recovery | BLOCKED |
| C6 | Deployment and rollback | PASS (static + mocked only); production BLOCKED and pre-Phase-B |
| C7 | Live application smoke tests | BLOCKED (partial: HTTP 200 on 2 endpoints) |
| C8 | Monitoring and observability | BLOCKED (partial: PM2 online, 0 restarts, 10h uptime) |

**Final recommendation remains `INCOMPLETE — EVIDENCE MISSING`**, with C-11 adding an explicit high-severity release blocker: the verified Phase B fixes are absent from the running production `main` branch.

---

## 18. Remediation Completion Record (in-repo follow-up, authorized scope only)

All remaining **source/config/test/documentation** items from the Phase C risk register have been completed on `arena/8936ace9-alaminn` with full gate verification. Production-side items (C-11 release, C-12 disk housekeeping, host-local Caddyfile/PM2 reconciliation, live verification of C1–C8) remain **BLOCKED** pending explicit authorization and host access.

| Risk ID | Status after remediation | What changed | Regression / gate evidence |
| --- | --- | --- | --- |
| C-01 | **IN-REPO FIXED; production confirmation BLOCKED** | `Caddyfile` (`header_up X-Forwarded-Host {host}`), `deploy/nginx-alaminn-info.conf` (`proxy_set_header X-Forwarded-Host $host`, `X-Forwarded-For $remote_addr`, `return 444` for unknown Host), `deploy/ols-vhost.conf` (`header X-Forwarded-Host $HOST`) — all proxy templates now overwrite client-supplied forwarded host/IP | `tests/unit/phase-c-proxy-hardening.test.ts` (3 PASS): template assertions + forged-Origin rejection when proxy overwrites `X-Forwarded-Host` |
| C-08 | **FIXED** | `src/lib/ai/free-router.ts`: remaining 4 unpinned `fetch` calls (`callZaiProvider`, `generateFreeEmbeddings`, Groq Whisper multipart, Cloudflare Whisper) converted to `pinnedConfiguredRequest` with DNS pinning, redirect rejection, timeouts, and 2–8 MiB caps; Groq multipart built explicitly as bounded `Buffer` | `tests/unit/phase-c-proxy-hardening.test.ts` asserts zero `fetch(` in `free-router.ts`; `free-ai-agents.test.ts` 21 PASS |
| C-09 | **FIXED** | Removed `__ALAMINN_TEST_SSRF_FETCH__` test-only hook from `src/lib/security/ssrf.ts`; `tests/unit/free-ai-agents.test.ts` now uses a Vitest-scoped `vi.mock("@/lib/security/ssrf")` bridge | `phase-c-proxy-hardening.test.ts` asserts hook absent; `phase-b-ssrf-verification.test.ts` 4 PASS |
| C-10 | **DOCUMENTED (in-repo)** | `docs/PRODUCTION-DEPLOYMENT-GUIDE.md` §10 adds the production alerting/monitoring checklist (downtime, disk exhaustion, DB connectivity, backup failures, high memory, crashes, auth abuse), proxy header contract, health-probe logging and log-redaction checks | Documentation review; live alerting configuration remains **BLOCKED** |
| C-13 (dependency drift) | **RECONCILED** | `package.json` and `package-lock.json` aligned to `next ^16.5.3` / `16.5.3` from `origin/main` `4aeba32`, eliminating the accidental downgrade of the Dependabot React bump; `git diff origin/main -- package.json` now shows only the typecheck heap option | `npm ci` + `npm run db:generate` PASS; host-local `Caddyfile`/`docker-compose.yml`/`ecosystem.config.cjs` diffs still require operator review |
| C-11 / C-12 / C-13 (host-local) / C-14 | **BLOCKED — production action required** | Deployment of this branch, ≥20G disk headroom, reconciliation of uncommitted production configs, and backup directory `chmod 700` require operator authorization | Not executed by this agent |

**Full quality-gate evidence (UTC `2026-12-24T20:00–20:13Z`):**
- `npm ci --no-audit --no-fund --ignore-scripts` + `npm run db:generate` — PASS
- `npm run db:schema:check` — PASS (2 files / 14 tests)
- `NODE_OPTIONS="--max-old-space-size=3072" npm run typecheck` — PASS (0 errors)
- `NODE_OPTIONS="--max-old-space-size=3072" npm run lint` — PASS (0 errors, 62 pre-existing warnings)
- `NODE_OPTIONS="--max-old-space-size=3072" npm run test:unit` — PASS (199 files / 1877 tests)
- `NODE_OPTIONS="--max-old-space-size=3072" npm run test:coverage` — PASS (44.81% statements, 40.22% branches, 50.65% functions, 48.24% lines at unmodified 40% thresholds; `coverage/lcov.info` produced)
- `NODE_OPTIONS="--max-old-space-size=3072" npm run test:disposable` — PASS (13 files / 96 integration tests + 22/22 security probes)
- `bash -n deploy/{deploy-release,healthcheck,rollback}.sh` — PASS; `git diff --check` — PASS

**Final recommendation remains `INCOMPLETE — EVIDENCE MISSING`** until C-11 (deploying the verified fixes to production) and the host-side production checks C1–C8 are completed under authorization.
