# ALAMINN test report — current local and named PR CI evidence

> Local and disposable CI checks do not establish production/staging behavior, live provider integrations, actual proxy topology, the active MySQL/MariaDB provider or schema, production backup/restore capability, scheduled cron operation, browser/device acceptance, or full product acceptance. See [`agent-platform/TEST-EVIDENCE-INDEX.md`](agent-platform/TEST-EVIDENCE-INDEX.md).

## Reproduced on the current source worktree

| Check | Result | Scope/limitation |
|---|---|---|
| `npm run test:unit -- --reporter=dot` | 78 files, 860 tests passed | Fresh local unit/lib suite; legacy knowledge-chunk/provider-catalog paths log non-fatal missing-table diagnostics. |
| `npx vitest run tests/integration --reporter=dot` | 18 files, 64 tests passed | Fresh isolated/mocked integrations, including owner-scoped knowledge/memory and queue lifecycle/recovery/submission; no live provider. |
| `npm run test:disposable` | Passed, exit 0; security 22/22 | Fresh disposable API/integration fixture; not live-provider or production-security acceptance. |
| `npm run typecheck` | Passed | Fresh TypeScript static check. |
| Scoped ESLint | Passed, no warnings | Changed bounded-body/API-gateway source/test scope; repository-wide lint has existing warnings. |
| Production build / standalone smoke | PR #112 GitHub Actions passed after the latest body-reader/API-gateway edits | Disposable CI database and secrets; artifact build + direct HTTP smoke only. Not browser/device acceptance or deployment. Existing custom Cache-Control warning remains. |
| `python3 tests/migrations/sqlite_replay.py` | Passed, rerun during follow-up preparation | Fresh/restored-copy replay, synthetic legacy chat/message, knowledge and queue upgrade checks with integrity/FK checks; disposable SQLite only. |
| Prisma schema validation/generation | Passed, rerun during follow-up preparation | Both SQLite and MySQL schemas validate; SQLite Prisma Client generated. Does not prove MySQL engine behavior. |
| Standalone HTTP smoke | Prior smoke: `/` and `/admin/ai-chat` 200; cron endpoint 503 without `CRON_SECRET`. Latest recorded earlier: selected public routes 200, anonymous admin dashboard 401, readiness probe 200. | Historical local built-server checks with synthetic SQLite and test-only secrets; direct HTTP, not browser/E2E or current deployment acceptance. |
| PR #112 GitHub Actions checks | All reported checks passed on code commit `84329a00d631ca938d94a2843d6e8e1426379017` | Quality gate, container readiness, MariaDB migration/persistence, Analyze, CodeQL, dependency review, gitleaks and npm audit. All run on isolated CI fixtures; not deployment verification. |
| MariaDB migration/persistence | Passed in disposable MariaDB 11.4 CI service | Historical-state upgrade, fresh migration replay, schema parity, persistence and synthetic dump/restore fixture; no shared/live or deployed DB. |
| Source inventory | 162 model blocks per schema; 21 SQLite / 18 MySQL migration directories | Source-history counts only; not deployed database evidence. |
| `git diff --check` | Passed | Whitespace/error-marker check only. |

## Acceptance status and limits

Local test results and the MariaDB 11.4 GitHub Actions job cover only their isolated fixtures. Provider behavior is mocked in tests; queue integration uses SQLite plus a fake router. The CI migration/persistence job is not evidence about the deployed provider or schema, and its synthetic dump/restore is not a production backup rehearsal. No browser/E2E session, external cron schedule, live provider request, staging/production action, or deployment was run. The unified persistent ALAMINN Agent/Digital Twin remains **PARTIAL — NOT COMPLETE**; see [`agent-platform/IMPLEMENTATION-REGISTER.md`](agent-platform/IMPLEMENTATION-REGISTER.md).
