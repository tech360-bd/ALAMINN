# Agent platform implementation report

**Current status: PARTIAL — NOT COMPLETE.** This branch now contains a limited canonical ALAMINN Agent Workspace slice, owner-scoped private reference knowledge, and durable/recoverable background execution for the existing AI workflow drafts. Local source/test evidence is not provider, MySQL/MariaDB, staging, production, or full-platform acceptance.

## Scope and preservation

- Work stayed on `arena/391153e0-alaminn`, based on `c56c04cc2476a31f5fec2975d5c9e0827bf0e7e2`; the pre-existing broad worktree was preserved. No reset, clean, branch switch, commit, push, persistent migration, or deployment was performed.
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

- `npm run test:unit -- --reporter=dot` — 75 files / 835 tests passed. Some legacy tests log non-fatal missing-table diagnostics against an intentionally uninitialized local test DB; the command exits successfully.
- `npx vitest run tests/integration --reporter=dot` — 17 files / 60 tests passed, including owner-scoped knowledge/memory and workflow queue recovery/submission integration tests.
- `npm run test:disposable` — exited 0; disposable API/integration run and security harness reported 22/22. This is not production-security acceptance.
- Both Prisma schemas validated; SQLite Prisma Client generated; SQLite migration replay passed for fresh, restored-copy, legacy-chat, knowledge, and workflow-queue cases.
- `npm run typecheck`, Agent UI/routes/libraries/executor-scoped ESLint with `--max-warnings=0`, and `git diff --check` passed.
- Production `npm run build` completed using a disposable SQLite fixture and local test secrets only. Existing custom Cache-Control warning remains.
- A standalone local production build smoke check returned HTTP 200 for `/` and `/admin/ai-chat`. The cron endpoint returned 503 without a configured cron secret, as expected. No browser/E2E session was run.

No provider credentials were inspected and no live provider generation/health request was made. No MySQL/MariaDB migration engine replay was run. No cron schedule, staging, production, backup/restore, or release acceptance was verified. Schema validation is not migration application; SQLite replay is not MySQL proof; mocked providers are not live evidence.

## Known incomplete work

- Full cross-channel/Digital Twin identity, task orchestration, capability lifecycle, authenticated Agent realtime/event replay, and Control Center acceptance.
- General-purpose queue/agent task model, multi-step orchestration, and exact-action approval-bound execution. The current queue only covers the existing AI workflow draft paths.
- Knowledge source provenance/citations beyond user-supplied labels, tenant-wide sharing, export, retention/expiry, correction/version history, and deletion policy acceptance.
- Live provider/data-retention review, live MySQL/MariaDB migration replay, browser/E2E role matrix, deployment cron scheduling, staging/production, and backup/restore acceptance.
- External dependency/license approval; no external source or provider integration was copied into the application.

## Evidence boundary

The active database provider/schema, deployed migration history, live data, backups, provider configuration, cron schedule, staging/production topology and recovery posture remain unknown and unverified. Deployment readiness remains **NOT READY**. Do not infer production readiness from the local preview or tests.
