# Deployment readiness — ALAMINN Agent platform

**Status: NOT READY. Overall implementation remains PARTIAL — NOT COMPLETE.** This document grants no permission to deploy or migrate.

## Local repository readiness

| Gate | State | Evidence / note |
|---|---|---|
| Follow-up scope reconciled | PASS | PR #111's merged tree is the current branch predecessor; only the genuinely changed/new delta was retained for this follow-up. No database or deployment changes were made. |
| Requirements/source mapping | PARTIAL | Existing auth/RBAC, chat, provider, task/approval, AgentOS, memory/knowledge, queue, realtime, schemas/migrations and tests mapped; full product acceptance remains open. |
| Canonical Agent identity/runtime | PARTIAL — IMPLEMENTED FOR CHAT | Fixed identity and General/MAYA/Jara modes; no unified identity governance across all channels/tasks. |
| Authorization and ownership | LOCAL TESTED | Existing `ai_tasks.*` permissions and owner-scoped chat/memory/knowledge operations; mock and isolated SQLite tests are not a browser/live-DB role matrix. |
| Private knowledge and retrieval | LOCAL SQLITE-TESTED | New user-owned `AgentKnowledgeDocument` is separate from memory and shared `KnowledgeChunk`; bounded lexical retrieval is owner-scoped. Provenance/citation, export, retention, correction/versioning and tenant-wide sharing remain incomplete. |
| Chat execution/idempotency/cancellation | LOCAL UNIT-TESTED | `AgentExecution` compare-and-set lifecycle and mocked chat-route behavior. It is separate from the new workflow queue. |
| Durable workflow queue | LOCAL SQLITE-INTEGRATION-TESTED | `AgentWorkflowJob` is transactionally enqueued for supported `AiTask` paths; lease/CAS, heartbeat, fenced writes, pre-generation recovery, ambiguous post-start outcome and audit paths are covered locally. Not a general Agent scheduler. |
| Cron endpoint/schedule | ENDPOINT LOCAL-SMOKED; SCHEDULE NOT CONFIGURED | Authenticated `/api/cron/agent-workflows` exists. HTTP smoke without `CRON_SECRET` returned 503 as expected. No deployment schedule/secret installation or scheduled run is verified. |
| SQLite schema/migration | PASS — DISPOSABLE REPLAY | Fresh, restored-copy, synthetic legacy chat/message, knowledge and queue migration checks passed. No migration applied to a shared/live DB. |
| MySQL/MariaDB schema/migration | DISPOSABLE CI REPLAY PASS; DEPLOYED STATE UNKNOWN | PR #112 CI passed MariaDB 11.4 history upgrade, fresh-database replay, schema parity, persistence and synthetic restore checks. No shared/live DB was changed; this does not identify the deployed provider. |
| Unit/integration/API/security checks | PASS LOCALLY; LIMITED SCOPE | 78 unit files / 860 tests; 18 integration files / 64 tests; focused body/webhook/schedule regressions 5 files / 32 tests; disposable API/security harness exited 0 with 22/22 checks. Providers are mocked; browser acceptance is not included. |
| Typecheck/lint/build | PASS IN PR CI; NO DEPLOYMENT | GitHub Actions on PR #112 passed typecheck, lint, tests, security, production build, standalone HTTP smoke, and container readiness after the latest edits. CI uses isolated fixtures and is not deployment or browser/device acceptance. |
| Provider operation | NOT VERIFIED | No credentials were read and no live provider request/health check was made. |
| Realtime/browser acceptance | NOT VERIFIED | No Agent realtime/event replay; no browser/E2E session. Direct HTTP smoke is not UI acceptance. |

## External operational readiness

| Gate | State | Limit |
|---|---|---|
| Active database provider/schema/migration state | UNKNOWN | Repository schema does not identify a deployed database or migration history. No live DB access. |
| Production backup and restore rehearsal | NOT VERIFIED | PR CI exercised a synthetic dump/restore fixture; no production/shared or externally supplied backup was read, created, or restored. |
| Deployment topology / secrets manager / TLS / proxy | NOT VERIFIED | Source inspection is not deployed-system evidence. |
| MySQL/MariaDB migration rehearsal | DISPOSABLE CI PASS; EXTERNAL REHEARSAL NOT VERIFIED | MariaDB 11.4 history/fresh replay and a synthetic restore fixture passed in CI. No staging/production DB or externally sourced backup was used. |
| Cron schedule/secret | NOT CONFIGURED / NOT VERIFIED | No external schedule or deployment secret was installed or triggered. |
| Staging | NOT AUTHORIZED / NOT VERIFIED | No staging environment or owner approval was supplied. |
| Production deployment/migration | NOT AUTHORIZED | Explicitly not performed; requires owner authorization. |

## Required next steps before any deployment decision

1. Complete independent review of the full code/schema/migration/docs diff and remaining Agent requirements.
2. Review the PR #112 disposable MariaDB 11.4 replay results; decide separately whether Agent-specific route/queue persistence needs a broader MySQL/MariaDB runtime matrix before any deployment decision. Keep CI fixture results separate from deployed evidence.
3. Add browser/E2E role-isolation and persistence-failure tests against disposable infrastructure.
4. Configure and verify the external cron schedule and secret only in an owner-authorized non-production environment; confirm worker timeout/concurrency against provider and platform limits.
5. Complete the separate exact-action approval/executor, remaining memory lifecycle, and authenticated realtime requirements before claiming a unified Agent platform.
6. Obtain explicit owner authorization, verify target/schema/provider, review drift, rehearse with a restorable backup, and prepare rollback before any staging/production work.

**NO-GO** for staging or production. Local code and test evidence supports review only. No production/staging operation, provider request, cron schedule, or live database migration was performed.
