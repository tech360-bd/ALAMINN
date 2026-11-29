# Test and verification evidence index

**Rule:** only commands run against this current branch are cited as current evidence. Unit tests and mocked providers do not prove live provider success. SQLite replay does not prove MySQL/MariaDB or deployed schema compatibility. No staging/production test is authorized.

## Current local worktree evidence

| ID | Command/check | Result | Evidence type | Notes / limits |
|---|---|---|---|---|
| AGENT-UNIT-01 | `npm run test:unit -- --reporter=dot` | PASS — 78 files / 860 tests | Unit/lib | Fresh in this continuation; legacy provider-catalog/knowledge-chunk tests emit non-fatal missing-table diagnostics against their local uninitialized DB; process exits 0. |
| AGENT-INT-01 | `npx vitest run tests/integration --reporter=dot` | PASS — 18 files / 64 tests | Local SQLite/mocked integration | Fresh in this continuation; includes private Agent knowledge/memory and workflow queue submission/recovery tests. No live provider. |
| AGENT-API-01 | `npm run test:disposable` | PASS — exit 0; security harness 22/22 | Disposable API/integration + security | Fresh in this continuation on a generated temporary SQLite app and test-only credentials. Not production-security acceptance or live-provider evidence. |
| BODY-01 | Focused gateway/body-limit/webhook/schedule regressions | PASS — 5 files / 32 tests | Unit + isolated integration/component | Covers chunked limits, gateway 413, multipart helper limits, signed UTF-8 Meta bytes, oversized comments/webhooks and schedule-event listener lifecycle; no browser E2E. |
| BODY-SCAN-01 | Source scan of inbound API body readers | No direct `req/request.json()`, `.text()`, or `.formData()` under `src/app/api` | Source audit | AI gateway uses bounded JSON; UMC has a separate streamed cap. Some JSON wrappers return 400 for over-limit bodies; all routes/multipart paths are not integration-tested and upstream buffering is unverified. |
| AGENT-UNIT-02 | Focused Agent knowledge/runtime/capability/execution-state/schema-parity units plus knowledge/workflow integrations | PASS — 7 files / 26 tests (previous focused run) | Unit + isolated SQLite integration | Separate focused run; broader current unit/integration results are listed above. |
| AGENT-MIG-01 | `python3 tests/migrations/sqlite_replay.py` | PASS — rerun during follow-up preparation | Disposable SQLite migration replay | Fresh, restored-copy, synthetic legacy chat/message, private knowledge, and workflow-queue checks; no shared/live DB. |
| AGENT-SCHEMA-01 | `node scripts/prisma-generate.mjs validate sqlite` and `... validate mysql` | PASS — rerun during follow-up preparation | Prisma schema validation | Both source schemas validate; not MySQL migration application/runtime proof. |
| AGENT-SCHEMA-02 | `npm run db:generate` (`node scripts/prisma-generate.mjs generate`) | PASS — rerun during follow-up preparation | SQLite Prisma generation / parity | SQLite client generated. MySQL engine behavior remains untested. |
| AGENT-QUALITY-01 | `npm run typecheck` | PASS | TypeScript | Static check only. |
| AGENT-QUALITY-02 | Scoped ESLint | PASS | ESLint | Earlier Agent-scoped lint passed; this continuation also passed targeted ESLint for bounded-body/API-gateway changes with `--no-ignore --max-warnings=0`. Repository-wide `npm run lint` has historical warnings. |
| AGENT-QUALITY-03 | `npm run build` with disposable SQLite `DATABASE_URL`, test-only `JWT_SECRET`/`EMAIL_FROM`, and `NEXT_TELEMETRY_DISABLED=1` | Previously passed; predates the latest body-reader/API-gateway edits | Production compilation/build | Test fixture only; existing custom Cache-Control warning remains. No current build or deployment test. |
| AGENT-SMOKE-01 | Standalone built server HTTP GET `/`, `/admin/ai-chat`, `/api/cron/agent-workflows` | Previously passed — 200 / 200 / 503 | Local HTTP smoke | Cron route returned 503 without `CRON_SECRET`, as expected; prior requests were not browser/E2E acceptance. The preview was stopped after the smoke check; predates latest body-reader/API-gateway edits. |
| AGENT-SMOKE-02 | Standalone built server GET `/`, `/api/health/ready`, `/higher-study`, `/english-learning`, `/work-with-me`, `/api/v1/admin/dashboard`; authenticated POST `/api/health/ready` | Previously passed — five GETs 200, anonymous admin API 401, readiness write probe 200 | Local production HTTP smoke with synthetic SQLite and test-only secrets | Confirms selected routes/auth boundary only; predates latest body-reader/API-gateway edits and is not browser/E2E, deployment, or live-data acceptance. |
| AGENT-QUALITY-04 | `git diff --check` | PASS | Patch hygiene | Whitespace/error-marker check only. |
| DOCS-01 | `npx vitest run tests/unit/operational-docs-safety.test.ts tests/unit/schema-parity.test.ts --reporter=dot` | PASS — 2 files / 47 tests (rerun after current documentation edits) | Documentation safety + schema parity | Bounded docs/examples selection; not a repository-wide secret, stale-claim, or instruction audit. |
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
