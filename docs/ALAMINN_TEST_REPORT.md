# ALAMINN test report — current local evidence

> These results are local repository checks only. They do not establish production/staging behavior, live provider integrations, actual proxy topology, MySQL runtime behavior, backups, restore capability, scheduled cron operation, or full product acceptance. See [`agent-platform/TEST-EVIDENCE-INDEX.md`](agent-platform/TEST-EVIDENCE-INDEX.md).

## Reproduced on the current source worktree

| Check | Result | Scope/limitation |
|---|---|---|
| `npm run test:unit -- --reporter=dot` | 78 files, 860 tests passed | Fresh local unit/lib suite; legacy knowledge-chunk/provider-catalog paths log non-fatal missing-table diagnostics. |
| `npx vitest run tests/integration --reporter=dot` | 18 files, 64 tests passed | Fresh isolated/mocked integrations, including owner-scoped knowledge/memory and queue lifecycle/recovery/submission; no live provider. |
| `npm run test:disposable` | Passed, exit 0; security 22/22 | Fresh disposable API/integration fixture; not live-provider or production-security acceptance. |
| `npm run typecheck` | Passed | Fresh TypeScript static check. |
| Scoped ESLint | Passed, no warnings | Changed bounded-body/API-gateway source/test scope; repository-wide lint has existing warnings. |
| `npm run build` | Prior build passed using local disposable SQLite fixture; predates latest body-reader/API-gateway edits | Historical production compilation only; no current build or deployment. Existing custom Cache-Control warning remains. |
| `python3 tests/migrations/sqlite_replay.py` | Passed, rerun during follow-up preparation | Fresh/restored-copy replay, synthetic legacy chat/message, knowledge and queue upgrade checks with integrity/FK checks; disposable SQLite only. |
| Prisma schema validation/generation | Passed, rerun during follow-up preparation | Both SQLite and MySQL schemas validate; SQLite Prisma Client generated. Does not prove MySQL engine behavior. |
| Standalone HTTP smoke | Prior smoke: `/` and `/admin/ai-chat` 200; cron endpoint 503 without `CRON_SECRET`. Latest recorded earlier: selected public routes 200, anonymous admin dashboard 401, readiness probe 200. | Historical local built-server checks with synthetic SQLite and test-only secrets; direct HTTP, not browser/E2E or current deployment acceptance. |
| Source inventory | 162 model blocks per schema; 21 SQLite / 18 MySQL migration directories | Source-history counts only; not deployed database evidence. |
| `git diff --check` | Passed | Whitespace/error-marker check only. |

## Acceptance status and limits

The checks above validate local code and bounded test behavior only. Provider behavior is mocked in tests; queue integration uses isolated SQLite plus a fake router. SQLite replay is not MySQL/MariaDB proof, and schema validation/client generation are not migration application. No MySQL/MariaDB engine replay, browser/E2E session, external cron schedule, live provider request, staging/production action, backup or restore was run. The unified persistent ALAMINN Agent/Digital Twin remains **PARTIAL — NOT COMPLETE**; see [`agent-platform/IMPLEMENTATION-REGISTER.md`](agent-platform/IMPLEMENTATION-REGISTER.md).
