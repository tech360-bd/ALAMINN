# Test and acceptance status — current worktree only

> This is not production acceptance. No production/staging environment, live database, backup, restore, deployment schedule, browser E2E session, external provider, or communications service was accessed or changed.

## Current local evidence

- `npm run test:unit -- --reporter=dot`: **75 files / 835 tests passed**. Some legacy provider-catalog/knowledge-chunk paths emit non-fatal missing-table diagnostics against their local uninitialized test DB; the suite exits 0.
- `npx vitest run tests/integration --reporter=dot`: **17 files / 60 tests passed**, including isolated Agent knowledge/memory and durable workflow queue submission/recovery integration tests.
- `npm run test:disposable`: exited 0 against a disposable SQLite app; the security harness reported **22/22**. This is not production-security or live-provider acceptance.
- `npm run typecheck` and Agent UI/routes/libraries/executor-scoped ESLint with `--max-warnings=0`: passed.
- Both Prisma schemas validate; SQLite Prisma Client generation succeeded. `python3 tests/migrations/sqlite_replay.py` passed fresh, restored-copy, synthetic legacy chat/message, knowledge and queue replay checks. No MySQL/MariaDB engine replay occurred.
- Production build completed with disposable fixture SQLite and local-only test secrets. Direct HTTP smoke returned `/` 200, `/admin/ai-chat` 200 and the cron endpoint 503 without `CRON_SECRET` (expected). No browser/E2E session was run.
- `git diff --check`: passed.
- Source inventory currently has 144 model blocks per schema, 20 SQLite migration directories and 17 MySQL migration directories. Counts are repository-only, not evidence about a deployed database.

## Acceptance gaps

MySQL/MariaDB migration/runtime replay is not verified. The chat route provider behavior is mocked, and queue integration uses isolated SQLite plus a fake router; live provider operation is unverified. External cron scheduling and secret installation, browser/device behavior, complete authorization/owner-isolation role matrix, deployed proxy trust, distributed rate limiting, live social/messaging/model providers, staging, production, backups, restore, rollback, and complete atomic requirement traceability remain **NOT VERIFIED** or **BLOCKED**. Canonical memory/knowledge lifecycle and exact-action approval/execution remain partial. The full cross-channel Agent/Digital Twin, generalized scheduler, and realtime platform remain incomplete.

See [`IMPLEMENTATION-STATUS.md`](IMPLEMENTATION-STATUS.md), [`MASTER-REQUIREMENTS-REGISTER.md`](MASTER-REQUIREMENTS-REGISTER.md), [`OMISSION-REPORT.md`](OMISSION-REPORT.md), and Agent-specific [`IMPLEMENTATION-REGISTER.md`](../agent-platform/IMPLEMENTATION-REGISTER.md) and [`TEST-EVIDENCE-INDEX.md`](../agent-platform/TEST-EVIDENCE-INDEX.md).
