# Test and verification evidence index

**Rule:** only commands run against this current branch are cited as current evidence. Unit tests and mocked providers do not prove live provider success. SQLite replay does not prove MySQL/MariaDB or deployed schema compatibility. No staging/production test is authorized.

## Current local worktree evidence

| ID | Command/check | Result | Evidence type | Notes / limits |
|---|---|---|---|---|
| AGENT-UNIT-01 | `npm run test:unit -- --reporter=dot` | PASS — 75 files / 835 tests | Unit/lib | Legacy provider-catalog/knowledge-chunk tests log non-fatal missing-table diagnostics against their local uninitialized DB; process exits 0. |
| AGENT-INT-01 | `npx vitest run tests/integration --reporter=dot` | PASS — 17 files / 60 tests | Local SQLite/mocked integration | Includes private Agent knowledge/memory and workflow queue submission/recovery tests. No live provider. |
| AGENT-API-01 | `npm run test:disposable` | PASS — exit 0; security harness 22/22 | Disposable API/integration + security | Uses a generated temporary SQLite app and test-only credentials. Not production-security acceptance or live-provider evidence. |
| AGENT-UNIT-02 | Focused Agent knowledge/runtime/capability/execution-state/schema-parity units plus knowledge/workflow integrations | PASS — 7 files / 26 tests (previous focused run) | Unit + isolated SQLite integration | Separate focused run; broader current unit/integration results are listed above. |
| AGENT-MIG-01 | `python3 tests/migrations/sqlite_replay.py` | PASS | Disposable SQLite migration replay | Fresh replay, restored-copy upgrade, synthetic legacy chat/message preservation, private knowledge, and workflow-queue checks; no shared/live DB. |
| AGENT-SCHEMA-01 | `node scripts/prisma-generate.mjs validate sqlite` and `... validate mysql` | PASS | Prisma schema validation | Both source schemas validate; not MySQL migration application/runtime proof. |
| AGENT-SCHEMA-02 | `node scripts/prisma-generate.mjs generate sqlite`; client/schema parity checks | PASS | SQLite Prisma generation / parity | SQLite client generated. MySQL engine behavior remains untested. |
| AGENT-QUALITY-01 | `npm run typecheck` | PASS | TypeScript | Static check only. |
| AGENT-QUALITY-02 | Scoped ESLint over affected Agent UI/routes/libraries/executor with `--max-warnings=0` | PASS | ESLint | Repository-wide `npm run lint` has historical warnings; scoped changed-source lint was clean. |
| AGENT-QUALITY-03 | `npm run build` with disposable SQLite `DATABASE_URL`, test-only `JWT_SECRET`/`EMAIL_FROM`, and `NEXT_TELEMETRY_DISABLED=1` | PASS | Production compilation/build | Test fixture only; existing custom Cache-Control warning remains. Not a deployment test. |
| AGENT-SMOKE-01 | Standalone built server HTTP GET `/`, `/admin/ai-chat`, `/api/cron/agent-workflows` | PASS — 200 / 200 / 503 | Local HTTP smoke | Cron route returned 503 without `CRON_SECRET`, as expected; requests were not browser/E2E acceptance. The preview was stopped after the smoke check. |
| AGENT-QUALITY-04 | `git diff --check` | PASS | Patch hygiene | Whitespace/error-marker check only. |
| DOCS-01 | `npx vitest run tests/unit/operational-docs-safety.test.ts --reporter=dot` | PASS — 1 file / 39 tests (rerun after current documentation edits) | Documentation safety | Bounded selection of docs/examples; not repository-wide secret, stale-claim, or instruction audit. |
| VITEST-RAW-01 | Bare `npx vitest run` without the disposable app fixture | NOT A VALID FULL-SUITE INVOCATION | Test harness note | Ten `tests/api` suites stopped at the disposable-target guard. Use `npm run test:disposable` for those API/security tests. The correct disposable script passed. |
| MYSQL-01 | MySQL/MariaDB migration engine replay | NOT RUN | Database engine unavailable locally | Prisma validation, static SQL review, and client generation are not engine replay. |
| PROVIDER-01 | Live provider operation/health | NOT RUN BY DESIGN | Provider | No credentials were inspected and no outbound model generation/health request was made. |
| CRON-01 | External schedule for `/api/cron/agent-workflows` | NOT CONFIGURED / NOT VERIFIED | Deployment operation | The authenticated endpoint exists; deployment schedule and secret installation require separate owner-approved operations. |
| BROWSER-01 | Browser/E2E acceptance | NOT RUN | Browser | Only direct HTTP smoke requests were made; no browser acceptance is claimed. |
| STAGING-01 | Staging | BLOCKED / NOT AUTHORIZED | External acceptance | No staging environment or owner approval supplied. |
| PRODUCTION-01 | Production / live migration / backup restore | BLOCKED / NOT AUTHORIZED | External acceptance | No production database, backup, restore, migration, provider, schedule, or deployment was accessed/performed. |

## Evidence interpretation

- A fake provider result proves route behavior under a controlled adapter, not a real provider operation.
- Generated Prisma clients and `validate` prove source/schema validity only. Static MySQL SQL review does not prove replay on MySQL/MariaDB.
- SQLite replay uses disposable synthetic data; it is not backup/recovery or production migration verification.
- The admin chat route's provider behavior is mocked in tests. The durable workflow queue is exercised against isolated SQLite and a fake router, not a live provider/deployed database.
- `npm run test:disposable` exercises the prescribed isolated API/security harness. It is not production-security acceptance or Agent browser acceptance.
- Production build and HTTP smoke requests used a fixture SQLite database and local-only secrets. They do not establish deployed environment configuration.
- Release readiness stays **NOT READY / PARTIAL — NOT COMPLETE** while any P0 acceptance gate or required staging/owner authorization is missing.
