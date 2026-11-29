# Agent platform implementation report

**Current status: PARTIAL — NOT COMPLETE.** This branch now contains a limited canonical ALAMINN Agent Workspace slice, owner-scoped private reference knowledge, and durable/recoverable background execution for the existing AI workflow drafts. Local source/test evidence is not provider, MySQL/MariaDB, staging, production, or full-platform acceptance.

## Scope and preservation

- Work stayed on `arena/391153e0-alaminn`, originally based on `c56c04cc2476a31f5fec2975d5c9e0827bf0e7e2`. PR #111 merged the earlier branch content into `main` at `c4ae60ec0f79e659ac3d73fe834cb4227884d881` with branch head `6b8be7b07737228b586814dec9a0b9cf54f03559`; the follow-up delta was restored and compared against that merged tree to avoid duplicating it. No persistent database migration or deployment was performed.
- Mapped existing auth/RBAC, chat routes/UI, provider gateway/config, AI task/approval paths, experimental AgentOS worker, knowledge stores, realtime rewrite, SQLite/MySQL schemas and migration histories, and test harnesses.
- Existing deployment-era documents were archived or replaced with bounded/current evidence notes in the existing worktree; the archived copies are historical and are not operational instructions.

## Implemented local slice

- One server-owned `AgentIdentity` (`alaminn-agent` / `alaminn`) with closed `general`, `maya`, and `jara` capabilities. MAYA/Jara are modes, not separate users, permissions, memories, or Agent identities.
- Existing authenticated AI Chat APIs/UI use RBAC and owner-scoped conversation operations. Chat retrieval combines bounded history with the current owner's explicit memories and private reference documents. Retrieved text is treated as untrusted context, not instructions. It is sent to the provider selected for that turn; the UI warns users not to save secrets.
- Explicit user memory remains separate from document knowledge. `AgentKnowledgeDocument` supports owner-scoped CRUD, an application-level 50-document creation limit per owner+canonical identity, 20–20,000-character content, and canonical-chat lexical retrieval of up to four excerpts with a 1,400-character snippet window plus up to two boundary ellipses. The cap is not backed by a concurrency-tested database constraint. There is no automatic learning, shared/global fallback, or reuse of the existing `KnowledgeChunk` corpus as a canonical Agent ACL boundary.
- Only authorized Jara turns can receive three fixed, read-only public research lookup tools. No send, publish, payment, destructive, arbitrary URL, or production operation tool is exposed. Tool/source results remain untrusted; returned links are filtered to HTTPS.
- `AgentExecution` remains a per-turn chat lifecycle/idempotency ledger. It is distinct from the new workflow queue. Chat provider response is buffered by the existing router before SSE display chunks are emitted; this is not token-level upstream streaming.
- `AgentWorkflowJob` durably queues supported canonical chat workflows, generic admin AI-task executions/reruns, and Higher Study SOP/proposal submissions with their `AiTask` records in the same transaction. Worker claims use compare-and-set leases, heartbeat/fencing, bounded batch size, and audit events. Expired leases are retried only before generation is marked started; after that, the job is failed with an explicit unknown-outcome state rather than risking duplicate generation. Generated review drafts remain subject to existing approval semantics; the canonical Agent workflow route requires human review.
- An authenticated cron endpoint (`/api/cron/agent-workflows`) processes one job per invocation. No deployment cron schedule is configured or verified. Approval is review metadata only; it does not trigger external messages, publication, or privileged actions.
- Added additive SQLite/MySQL source migrations for canonical chat, memory, tool sources, workflow links, private knowledge, and the workflow queue. No persistent/shared/live database migration was applied.

## Current local verification evidence

Exact commands/results and limitations are indexed in `TEST-EVIDENCE-INDEX.md`. Current local evidence includes:

- `npm run test:unit -- --reporter=dot` — 78 files / 860 tests passed. Some legacy tests log non-fatal missing-table diagnostics against an intentionally uninitialized local test DB; the command exits successfully.
- `npx vitest run tests/integration --reporter=dot` — 18 files / 64 tests passed, including owner-scoped knowledge/memory and workflow queue recovery/submission integration tests.
- `npm run test:disposable` — rerun after inquiry body-limit and security-probe isolation edits; exited 0 and the disposable security harness reported 22/22. This is not production-security acceptance.
- Both Prisma schemas validated, SQLite Prisma Client generated, and SQLite migration replay passed during follow-up preparation for fresh, restored-copy, legacy-chat, knowledge, and workflow-queue cases.
- `npm run typecheck`, targeted ESLint for the bounded-body/API-gateway sources and regression tests with `--no-ignore --max-warnings=0`, and `git diff --check` passed.
- A prior local production `npm run build` and direct HTTP smoke used disposable SQLite/test secrets and predate the latest body-reader/API-gateway edits; those historical local results are not current-build or browser acceptance.

## GitHub Actions evidence for PR #112

For code commit `84329a00d631ca938d94a2843d6e8e1426379017`, all PR checks passed: Typecheck/Lint/Test/Security/Build (including production build and standalone HTTP smoke), container build/runtime readiness, the MariaDB migration/persistence job, JavaScript/TypeScript analysis, CodeQL, dependency review, gitleaks, and production npm audit. The MariaDB job used a disposable MariaDB 11.4 service for history upgrade, fresh replay, schema parity, persistence, and synthetic backup/restore checks. This is CI fixture evidence, not an applied migration, real backup rehearsal, or deployment verification.

No provider credentials were inspected and no live provider generation/health request was made. No cron schedule, staging, production, shared/live database, external backup/restore, or release operation was performed. CI schema/migration results do not identify the deployed database/provider or prove browser/device acceptance; mocked providers are not live evidence.

## Known incomplete work

- Full cross-channel/Digital Twin identity, task orchestration, capability lifecycle, authenticated Agent realtime/event replay, and Control Center acceptance.
- General-purpose queue/agent task model, multi-step orchestration, and exact-action approval-bound execution. The current queue only covers the existing AI workflow draft paths.
- Knowledge source provenance/citations beyond user-supplied labels, tenant-wide sharing, export, retention/expiry, correction/version history, and deletion policy acceptance.
- Live provider/data-retention review, deployed database/schema verification and Agent queue runtime on MySQL/MariaDB, browser/E2E role matrix, deployment cron scheduling, staging/production, and production backup/restore acceptance.
- External dependency/license approval; no external source or provider integration was copied into the application.

## Evidence boundary

The active database provider/schema, deployed migration history, live data, backups, provider configuration, cron schedule, staging/production topology and recovery posture remain unknown and unverified. Deployment readiness remains **NOT READY**. Do not infer production readiness from the local preview or tests.
