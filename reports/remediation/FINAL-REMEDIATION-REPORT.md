# Final Remediation Report — `tech360-bd/ALAMINN`

- **Branch:** `arena/64d18549-alaminn` (branched from `main` @ `97d93e694f0569cab26ad67e148bd4673cdcd00e`)
- **Date:** 2026-12-16
- **Scope:** End-to-end security, runtime, CI/CD, database hygiene, and dependency remediation (Phases 0–7)
- **Overall Result:** All sandbox-executable checks **PASS** (`typecheck`, `lint`, 190/190 Vitest files / 1,803 tests, `db:schema:check`, `sqlite_replay.py`, `client-parity`, `audit:prod`, production `next build`, and `node server.js` standalone smoke test). Daemon/binary-dependent checks (`docker`, `mariadb`, `redis-server`, Playwright browsers, JDK/Android SDK, `prisma` remote schema engine, `caddy`/`nginx`/`pm2`) remain `BLOCKED` locally and are delegated to GitHub Actions CI or the target deployment host.

## Phase Index

- `reports/remediation/PHASE-00-BASELINE.md` — Repository baseline, inventory, and environment constraints
- `reports/remediation/PHASE-01-CRITICAL-SECURITY.md` — Critical auth/MFA, RBAC/sandbox, SSRF, proxy/rate-limit, secret isolation, and `DATABASE_PROVIDER` parity
- `reports/remediation/PHASE-02-HIGH-SECURITY.md` — High-severity crypto, MCP, password policy/reset ordering, learning integrity, concurrency, uploads, webhooks, and cron auth
- `reports/remediation/PHASE-03-RUNTIME-AND-SERVICES.md` — `bun-shim.ts`, `server-ai-service.ts`, 6 `mini-services/*`, Android/Desktop clients, and `public/sw.js`
- `reports/remediation/PHASE-04-CICD-AND-DEPLOY.md` — `package.json` scripts, `start-prod.sh`, `check-env.mjs`, `next.config.ts`, Nginx/OLS configs, and GitHub Actions workflows
- `reports/remediation/PHASE-05-DATABASE-AND-HYGIENE.md` — Stray Prisma migration/RLS removal, `SCHEMA_VERSION` bump, MySQL URL/adapter verification
- `reports/remediation/PHASE-06-DEPENDENCIES.md` — Added `ioredis@^6.2.0`, removed 3 unused devDependencies (43 packages pruned), aligned `eslint-config-next` & `playwright`
- `reports/remediation/PHASE-07-VERIFICATION.md` — Complete verification matrix & sandbox-blocked items
- `reports/remediation/FINDINGS-MATRIX.csv` — Machine-readable summary of findings, severity, status, and primary file paths

## Key Behavioral / Operator Notes

1. **`TRUST_PROXY` now defaults to `false`** (Phase 1): set `TRUST_PROXY=true` only behind a trusted reverse proxy that overwrites `X-Real-IP`.
2. **Dedicated secrets in production**: `MFA_ENCRYPTION_KEY` (≥32 bytes) is required for privileged MFA encryption/rotation (`server.js` & `scripts/check-env.mjs`); `CRON_SECRET` minimum raised to 32 bytes in production; `server-ai-service.ts` accepts only `INTERNAL_SERVICE_SECRET` (no `AUTH_SECRET`/`JWT_SECRET` fallback); `SESSION_SECRET` / `resolveStaffSecret()` fails closed in production.
3. **Coding sandbox**: host-process execution fails closed with `SANDBOX_EXECUTION_DISABLED`; execution requires the isolated container runtime.
4. **Practice test scoring**: `POST /api/v1/english-learning/progress` rejects client-supplied `scorePercent` for practice tests (`400 client_score_not_allowed`); tests must be graded server-side via `POST /api/v1/english-learning/practice-tests/[slug]/submit`.
5. **Webhook replay default**: `/api/v1/webhooks/inbox/[channel]` defaults `META_WEBHOOK_MAX_AGE_SECONDS` to `900` (15 minutes, clamped to ≤86,400s).
6. **PM2 / Docker / `start-prod.sh`**: `pm2:*` scripts target `alaminn-info`; `docker:run` binds `127.0.0.1:3000:3000` with `--env-file .env.config`; `start-prod.sh` defaults to port `3056`, generates all required secrets on first run, and execs `node server.js`.
7. **New regression suites**: `tests/unit/phase1-security-remediation.test.ts` (13 tests), `tests/unit/phase2-security-remediation.test.ts` (5 tests), and `tests/unit/phase3-4-runtime-and-hygiene.test.ts` (5 tests).
