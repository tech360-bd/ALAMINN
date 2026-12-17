# Phase 5 — Database, Schema Hygiene & Data Integrity Report

- **Branch:** `arena/64d18549-alaminn` (base `97d93e694f0569cab26ad67e148bd4673cdcd00e`)
- **Date:** 2026-12-16
- **Status:** Complete (MariaDB 11.4 live replay `BLOCKED` in sandbox; enforced in CI `mariadb-history` job)

## Summary of Changes

- Removed orphan `prisma/migrations/00000000000000_mysql_initial/migration.sql` (59 KB stray directory outside `prisma/migrations/mysql/`, zero references across the repository).
- Removed unsupported `prisma/rls/postgres-rls.sql` (PostgreSQL-only policy file in a SQLite/MariaDB project, zero references).
- Updated `SCHEMA_VERSION` in `src/lib/db.ts` from `v16-cage-governance-bilingual-rag-companion-2026-12` to `v17-admin-mfa-totp-public-chat-2026-12` to match the latest migration (`20261212213000_admin_mfa_totp`).
- Verified `src/lib/database-url.ts` intentionally rejects query-string options on `mysql://` (enforced by `tests/unit/database-url.test.ts`) so TLS/pool configuration flows strictly through explicit environment variables (`DATABASE_SSL`, `MYSQL_SSL_CA`, `DATABASE_POOL_LIMIT`, `DATABASE_ACQUIRE_TIMEOUT_MS`); `src/lib/prisma-adapter.ts` sets `charset: "utf8mb4"` and enforces `rejectUnauthorized: true` whenever TLS is enabled.
- Verified `src/lib/ai/public-chat-session.ts` remains actively used and tested (`public-chat-history-security`, `public-chat-route-history-hardening`, `security-final-phase`) — retained.
- Verified exact 203-model parity between `prisma/schema.prisma` (SQLite) and `prisma/schema.mysql.prisma` (MySQL/MariaDB).

## Verification

| Check | Result | Notes |
|---|---|---|
| `npm run db:schema:check` | **PASS** | Both schemas valid; 14/14 parity & MySQL-compat tests PASS |
| `python3 tests/migrations/sqlite_replay.py` | **PASS** | Fresh, restored-copy, legacy-chat, additive-upgrade checks PASS |
| `node tests/migrations/client-parity.mjs sqlite` | **PASS** | 203 models, 0 enums |
| `node scripts/prisma-generate.mjs generate mysql` + restore `sqlite` | **PASS** | Verified in Phase 1 |
| Live MariaDB 11.4 migration & backup-restore replay | **BLOCKED** | No `mariadb`/`docker` daemon in sandbox; runs in CI |
