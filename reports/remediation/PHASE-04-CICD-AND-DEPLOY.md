# Phase 4 — CI/CD, Deployment Config & Scripts Remediation Report

- **Branch:** `arena/64d18549-alaminn` (base `97d93e694f0569cab26ad67e148bd4673cdcd00e`)
- **Date:** 2026-12-16
- **Status:** Complete (Docker/Nginx/OLS/PM2 live daemon verification `BLOCKED` in sandbox)

## Summary of Changes

### 4.1 `package.json` Scripts
- Removed 13 dead scripts referencing nonexistent files (`brahma:browser`, `brahma:screenshots`, `brahma:seed`, `brahma:verify-admin`, `brahma:verify-page`, `brahma:verify-site`, `images:audit`, `images:derivatives`, `images:derivatives:check`, `images:manifest`, `images:manifest:check`, `images:quarantine`, `images:quarantine:restore`) and removed the nonexistent `generate-image-derivatives.ts` step from `images:optimize`.
- Aligned `pm2:start` and `pm2:reload` with `ecosystem.config.cjs`'s canonical process name (`alaminn-info`, previously `alaminn`) and fixed exit-code chaining (`pm2 delete ... || true; pm2 start ... && pm2 save`).
- Hardened `docker:run` to publish on loopback only (`127.0.0.1:3000:3000`) and load `--env-file .env.config` instead of `.env`.

### 4.2 Production Launchers & Env Checks
- `start-prod.sh`: added auto-generation of `INTEGRATION_ENCRYPTION_KEY`, `MFA_ENCRYPTION_KEY`, and `INTERNAL_SERVICE_SECRET` (32 random hex-encoded bytes each, `chmod 600` / `umask 077`) on first run; aligned default `PORT` to `3056` (matching `ecosystem.config.cjs`, `Caddyfile`, `nginx-alaminn-info.conf`, and `ols-vhost.conf`); set `DATABASE_PROVIDER="${DATABASE_PROVIDER:-sqlite}"`; and switched final `exec` from `node .next/standalone/server.js` to `node server.js` so startup secret & provider validation always runs.
- `scripts/check-env.mjs`: added production requirement for `MFA_ENCRYPTION_KEY` (≥32 bytes).
- `next.config.ts`: removed hardcoded external/vendor origins (`"21.0.4.174"`, `"*.space-z.ai"`) from `allowedDevOrigins`, keeping `*.e2b.app`, `127.0.0.1`, `localhost`, plus optional comma-separated `ALLOWED_DEV_ORIGINS`.

### 4.3 Reverse Proxy Configs
- `deploy/nginx-alaminn-info.conf`: redirected HTTP→HTTPS to canonical `https://alaminn.info$request_uri` (no arbitrary `$host` reflection); added `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto` to `location = /socket.io/umc`; repeated `Strict-Transport-Security` / `X-Content-Type-Options` / `X-Frame-Options` inside child `location` blocks that use `add_header` (since Nginx does not inherit parent `add_header` directives when a child specifies any).
- `deploy/ols-vhost.conf`: aligned `X-Frame-Options: DENY` in `/_next/static/` and updated the commented CSP guidance to prohibit overriding Next.js's per-request nonce CSP with `'unsafe-inline' 'unsafe-eval'`.

### 4.4 GitHub Actions Workflows
- `.github/workflows/ci.yml`: added explicit top-level `permissions: { contents: read }`; switched the standalone smoke test from `node .next/standalone/server.js` to `node server.js`; added a `DATABASE_PROVIDER=mysql` container & migrator build verification step in `container` asserting the generated Prisma client embeds `provider = "mysql"`.
- `.github/workflows/supply-chain.yml`: tightened `dependency-review` `fail-on-severity` from `critical` to `high` (matching `scripts/audit-prod.mjs`).

## Verification

| Check | Result | Notes |
|---|---|---|
| `bash -n start-prod.sh` | **PASS** | Valid bash syntax |
| `node --check ecosystem.config.cjs scripts/check-env.mjs` | **PASS** | Valid JS |
| All `package.json` script targets exist | **PASS** | `ALL_SCRIPTS_EXIST_OK` |
| `tests/unit/deploy/provisioning-security.test.ts` | Verified in Phase 7 | |
| Docker / MariaDB / Nginx / OLS / PM2 execution | **BLOCKED** | Not installed in sandbox; validated via CI |
