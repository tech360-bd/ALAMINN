# ALAMINN test report — current local evidence

> These results are local repository checks only. They do not establish production/staging behavior, live provider integrations, actual proxy topology, MySQL runtime behavior, backups, restore capability, scheduled cron operation, or full product acceptance. See [`agent-platform/TEST-EVIDENCE-INDEX.md`](agent-platform/TEST-EVIDENCE-INDEX.md).

## Reproduced on the current source worktree

| Check | Result | Scope/limitation |
|---|---|---|
| `npm run test:unit -- --reporter=dot` | 75 files, 835 tests passed | Unit/lib suite; legacy knowledge-chunk/provider-catalog paths log non-fatal missing-table diagnostics. |
| `npx vitest run tests/integration --reporter=dot` | 17 files, 60 tests passed | Isolated/mocked integrations, including owner-scoped knowledge/memory and queue lifecycle/recovery/submission; no live provider. |
| `npm run test:disposable` | Passed, exit 0; security 22/22 | Disposable API/integration fixture; not live-provider or production-security acceptance. |
| `npm run typecheck` | Passed | TypeScript static check. |
| Scoped ESLint | Passed, no warnings | Affected Agent UI/routes/libraries/executor only; repository-wide lint has existing warnings. |
| `npm run build` | Passed using local disposable SQLite fixture | Production build compilation only; no deployment. Existing custom Cache-Control warning remains. |
| `python3 tests/migrations/sqlite_replay.py` | Passed | Fresh replay, restored-copy upgrade, synthetic legacy chat/message, knowledge and queue replay with integrity/FK checks; disposable SQLite only. |
| Prisma schema validation/generation | Passed | Both SQLite and MySQL schemas validate; SQLite Prisma Client generated. Does not prove MySQL engine behavior. |
| Standalone HTTP smoke | `/` 200; `/admin/ai-chat` 200; cron endpoint 503 without `CRON_SECRET` | Local built server only; direct HTTP, not browser/E2E. |
| Source inventory | 144 model blocks per schema; 20 SQLite / 17 MySQL migration directories | Source-history counts only; not deployed database evidence. |
| `git diff --check` | Passed | Whitespace/error-marker check only. |

## Acceptance status and limits

The checks above validate local code and bounded test behavior only. Provider behavior is mocked in tests; queue integration uses isolated SQLite plus a fake router. SQLite replay is not MySQL/MariaDB proof, and schema validation/client generation are not migration application. No MySQL/MariaDB engine replay, browser/E2E session, external cron schedule, live provider request, staging/production action, backup or restore was run. The unified persistent ALAMINN Agent/Digital Twin remains **PARTIAL — NOT COMPLETE**; see [`agent-platform/IMPLEMENTATION-REGISTER.md`](agent-platform/IMPLEMENTATION-REGISTER.md).
