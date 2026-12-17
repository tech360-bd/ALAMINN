# Phase 1 — Critical Security Remediation Report

- **Branch:** `arena/64d18549-alaminn` (base `97d93e694f0569cab26ad67e148bd4673cdcd00e`)
- **Date:** 2026-12-16
- **Status:** Complete (all sandbox-executable checks PASS; Docker/MariaDB/Redis live runtime verification remains `BLOCKED` on missing sandbox daemons — see below)

## Summary of Changes

### 1.1 Privileged MFA & Login Hardening
- Unified canonical MFA storage on `User.mfa*` for both `SUPER_ADMIN` and `OWNER` via `isMfaPrivilegedRole()` (`src/lib/auth/mfa-policy.ts`).
- `getSuperAdminMfaPolicy()` defaults to `required` in `NODE_ENV=production` (retaining `warn` in dev/test) and fails closed on malformed `SUPER_ADMIN_MFA_REQUIRED_AFTER`.
- `src/lib/auth/mfa.ts` enforces dedicated `MFA_ENCRYPTION_KEY` (≥32 bytes) in production for writes (`v2d`/`v1` decrypt-only for migration) and strict AES-256-GCM parameters (`iv=12B`, `tag=16B`, `authTagLength: 16`).
- `src/lib/auth/mfa-challenge.ts` binds every challenge JWT to `passwordStamp(passwordHash)`, `sessionVersion`, and `source` (`"user" | "legacy_setting"`).
- Added `src/lib/auth/mfa-route-helpers.ts` with `Cache-Control: no-store`, audit IP hashing, and local + distributed pair/account lockout helpers (never keyed solely by `challengeId`).
- Hardened `POST /api/v1/auth/login` and all 7 `/api/v1/auth/mfa/*` routes (`status`, `setup`, `confirm`, `challenge`, `disable`, `recovery/regenerate`, `sessions/revoke`):
  - Challenge token is stored strictly in the `HttpOnly` `admin_mfa_challenge` cookie (removed from JSON response body).
  - Corrupt or missing MFA secrets fail closed with HTTP `503`.
  - One-time challenge consumption (`consumeMfaChallengeOnce`), password-stamp/session-version/role verification, atomic migration of legacy `Setting` `mfa_totp:admin:<id>` records to `User`, and cleanup of legacy `Setting` on `confirm`/`disable`.
  - Persists `mfaLastUsedStep` / burns recovery code on `sessions/revoke`.
- Blocked bridged `kind === "admin"` accounts on legacy `/api/auth/mfa/{setup,enable,disable,recovery}` (`403`, directing them to `/api/v1/auth/mfa/*`), and moved `/api/auth/{login,mfa/setup,mfa/enable,mfa/verify,mfa/recovery}` to `rateLimitKey(req)` (+ `consumeCriticalRateLimit` on login/verify).
- Updated `src/app/admin/login/page.tsx` and `src/components/admin/mfa-settings-card.tsx` copy for `SUPER_ADMIN` and `OWNER`.

### 1.2 `alamin-ai` RBAC & Coding Sandbox Isolation
- Added `isPrivilegedRole()` in `src/lib/rbac.ts`; verified `security_settings.update` and `ai_tasks.delete` belong strictly to `OWNER`/`SUPER_ADMIN`.
- Gated `decide`, `coding_inspect`, and `coding_worktree` in `src/app/api/v1/admin/alamin-ai/orchestrator/route.ts`, `emergency_stop` in `src/app/api/v1/admin/alamin-ai/route.ts`, `set_scorer_mode` and `approve_quarantined` in `src/app/api/v1/admin/alamin-ai/knowledge-library/route.ts`, and `PATCH` in `src/app/api/v1/admin/alamin-ai/skill-registry/route.ts` on `isPrivilegedRole` + `security_settings.update`.
- Derived `trustBoundary` from `isPrivilegedRole` in `orchestrator` and `knowledge-library` (blocking non-owner `private_owner` reads/ingests).
- Enforced Skill Registry ownership and separation of duties (`src/lib/personal-intelligence/skill-registry.ts`): records `_meta.stagedById` in `executionLimitsJson`, blocks overwriting active or foreign-staged skills without privileged permission (`SKILL_OVERWRITE_FORBIDDEN`), and rejects self-approval (`SKILL_SELF_APPROVAL_FORBIDDEN`).
- Scoped `GET /api/v1/admin/alamin-ai/governance` to `audit_logs.view` (per-user receipts only) and global `?export=true` + full hash-chain verification to `audit_logs.export` via optional `userId` filter in `exportGovernanceReceiptBundle()`.
- Hardened `src/lib/personal-intelligence/coding-sandbox.ts` and `scripts/coding-sandbox-worker.ts`:
  - Blocked edits to `package.json`/`tsconfig.json` (`assertAuthorizedEditPath`) and leading-dash path arguments.
  - Hardened `git` flags (`core.hooksPath=/dev/null`, `core.fsmonitor=false`, `core.sshCommand=false`, `core.attributesfile=/dev/null`, `core.autocrlf=false`, `core.quotePath=false`), `--` on `git add -N`, and `--no-ext-diff` on `git diff`.
  - SSRF-validated non-loopback `CODING_SANDBOX_WORKER_URL` (HTTPS + public DNS only).
  - Added 512 KB bounded body reader and `executeIsolatedWorktreeProposalAsync` for the HTTP worker.
  - **Disabled host `vitestTarget` execution by default** (`SANDBOX_EXECUTION_DISABLED`, HTTP `503`). Execution now requires `CODING_SANDBOX_ENABLE_EXECUTION=true`, `CODING_SANDBOX_CONTAINER_IMAGE`, and a verified `docker`/`podman` runtime launched with `--rm --network=none --read-only --cap-drop=ALL --security-opt=no-new-privileges --user=65534:65534 --pids-limit=128 --memory=512m --cpus=1 --tmpfs=/tmp:rw,noexec,nosuid,size=128m` and read-only bind mounts.

### 1.3 Shared DNS-Pinned SSRF Defense
- Rebuilt `src/lib/security/ssrf.ts` with `allowLoopbackInDev` support for async resolved loopback (strictly non-production), `customLookup` injection, and shared `pinnedHttpRequest()` (`agent: false`, explicit `family` + pinned `lookup`, non-IP TLS `servername`, redirect rejection option, timeout, `maxResponseBytes`, optional `discardNon2xxBody`).
- Migrated all 5 outbound HTTP callers to `pinnedHttpRequest()`:
  - `src/lib/integrations/connectors.ts` (added production-guarded `setConnectorProbeForTests`, moved Elastic Email & Textbelt API keys out of URL query strings into header/POST body, tightened `testTemporal` HTTP allowance to dev loopback only).
  - `src/app/api/v1/ecosystem/copilot/route.ts` (LiteLLM call).
  - `src/lib/api-platform/webhooks.ts`.
  - `src/lib/uci/source-fetch.ts`.
  - `src/lib/personal-intelligence/knowledge-library.ts`.
- Enforced `assertIntegrationAllowedToEnable(id)` in `src/app/api/v1/admin/integrations/[id]/test/route.ts` to match `PUT /api/v1/admin/integrations`.

### 1.4 Docker / Prisma MySQL & SQLite Parity
- Added `ARG DATABASE_PROVIDER=sqlite` to `Dockerfile` across all stages; `builder` builds Next.js standalone with an ephemeral SQLite DB, then swaps in and verifies the `mysql` generated Prisma client in `.next/standalone/node_modules/.prisma/client` when `DATABASE_PROVIDER=mysql`; installed `ca-certificates` in `runner`.
- Updated `scripts/prisma-generate.mjs` to respect `DATABASE_PROVIDER` env when CLI arg is omitted.
- Added `assertGeneratedClientMatchesUrl()` in `src/lib/prisma-adapter.ts` and startup provider/client verification (plus secret-length checks) in `server.js`.

### 1.5 Trusted Proxy & `ioredis` Distributed Rate Limiter
- Added `isTrustedProxyEnabled()` (`TRUST_PROXY=true|1|yes`, default `false` fail-closed) in `src/lib/auth/ratelimit.ts`, gating `trustedProxyIp()` and `normalizeProxyIpHeaders()`.
- Replaced raw socket RESP code in `src/lib/security/rate-limit-distributed.ts` with `ioredis@^6.2.0` + atomic Lua fixed-window script, pooled clients, `closeRateLimitRedisClients()`, `rediss://` TLS (omitting SNI for IP literals), IPv6 bracket handling, ACL/password/db parsing, and fail-closed `consumeCriticalRateLimit`.
- Updated `docker-compose.yml` (loopback-only `127.0.0.1:${HOST_PORT:-3000}:3000`, `DATABASE_PROVIDER` build arg, `TRUST_PROXY`, fixed `env_file` override order so `.env.config` overrides `.env`), `Caddyfile` (added `X-Real-IP`/`Host`/`X-Forwarded-*` on `/socket.io/umc*` and preserved default `3056` port from HEAD via `{$CADDY_UPSTREAM:127.0.0.1:3056}`), `deploy/nginx-ai-os.conf` (added `X-Real-IP` on `/openwebui/`), and `.env{.config,,.production}.example`.

### 1.6 Secrets, Logout & Proxy Hygiene
- Centralized `mapUserRoleToStaffRole()` in `src/lib/auth/rbac.ts` and reused it in `src/proxy.ts`.
- `resolveStaffSecret()` (`src/lib/auth/secret.ts`) refuses `JWT_SECRET`/`AUTH_SECRET` fallback in production (requires dedicated `SESSION_SECRET` ≥32B).
- `verifyToken()` (`src/lib/auth/jwt.ts`) rejects non-integer/negative `sv`.
- Both logout routes (`/api/auth/logout`, `/api/v1/auth/logout`) and `destroySession()` revoke both `staffSession` and `adminSession`, clear all session/challenge cookies with matching attributes, and return `503` on DB failure while still clearing cookies.
- `src/proxy.ts` sanitizes `x-request-id` (`^[a-zA-Z0-9._-]{1,128}$`) and forwards `requestHeaders` on `projectNotFound` rewrites.

## Verification

| Check | Result | Notes |
|---|---|---|
| `npm install --save ioredis@^6.2.0 && npm run audit:prod` | **PASS** | 0 vulnerabilities |
| `NODE_OPTIONS="--max-old-space-size=3072" npm run typecheck` | **PASS** | 0 errors (re-run at Phase 7) |
| `node --check server.js` | **PASS** | Syntax valid |
| Targeted Vitest (15 existing files + `tests/unit/phase1-security-remediation.test.ts`) | **PASS** | 157/157 tests passing |
| `node scripts/prisma-generate.mjs generate mysql` + restore `sqlite` | **PASS** | `MYSQL_CLIENT_OK`, `SQLITE_CLIENT_OK` |
| Live `docker build` (SQLite + MySQL), live MariaDB, live Redis | **BLOCKED** | No `docker`/`mariadb`/`redis-server` binary in sandbox; verify in CI (Phase 5 workflow updates) |
