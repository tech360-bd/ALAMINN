# ALAMINN Agent Platform — implementation register

**Current status: PARTIAL — NOT COMPLETE.** The current worktree contains a canonical AI Workspace slice, owner-scoped private knowledge, and a bounded durable queue for existing AI workflow drafts. Local tests and the named disposable MariaDB CI replay do not establish the active/deployed database, live provider, scheduled worker, staging, production, or full-platform acceptance.

**Repository:** `/home/user/ALAMINN`; branch `arena/391153e0-alaminn`; original base `c56c04cc2476a31f5fec2975d5c9e0827bf0e7e2`. PR #111 was merged into `main` with branch head `6b8be7b07737228b586814dec9a0b9cf54f03559`; this follow-up scope was reconciled against that merged tree so already-merged content is not duplicated. No persistent DB migration or deployment occurred.

## Local code proposal addition (2026-12-28)

An opt-in, separate review-only worker now exists at `/admin/ai-agents/evolution`.
It uses fixed-loopback Ollama with a closed small-model list, accepts only
explicitly supplied evolvable files, and delegates only creation of an audited
AI task draft under current caller permissions. Patch export and user-directed
external-feedback iteration are implemented; code execution/application,
privilege changes, model training, and deployment are not. It intentionally does
not use the general provider router or change canonical chat tools. The separate
dashboard advice drawer still uses the normal router. No migration, external
repository import, new dependency, or real model verification is implied. See
[LOCAL-CODE-EVOLUTION.md](LOCAL-CODE-EVOLUTION.md) for scope, setup, data access,
tests, and limitations. Older source-map/evidence entries below describe the
prior Workspace/queue slice, not acceptance of this worker.

## Status vocabulary

- **IMPLEMENTED** — repository code/artifact exists; not a test claim.
- **UNIT-TESTED / INTEGRATION-TESTED / API-TESTED / E2E-TESTED** — only with named local evidence; mocked dependencies are called out.
- **PROVIDER-VERIFIED / STAGING-VERIFIED / PRODUCTION-VERIFIED** — requires separately authorized direct operation evidence; none is implied by repository tests.
- **PARTIAL** — a limited slice exists but acceptance criteria remain.
- **NOT IMPLEMENTED / NOT VERIFIED / BLOCKED** — no sufficient code/evidence, or external authorization/configuration is missing.

## Source map and current implementation

| Concern | Paths | Current evidence / limit |
|---|---|---|
| Existing admin chat UI | `src/app/admin/ai-chat/page.tsx` | General/MAYA/Jara capability selector; explicit memory and private knowledge controls; workflow submission/status UI. One identity, not separate assistants. |
| Persistent chat APIs | `src/app/api/v1/admin/ai-chat/conversations/**` | Existing session/RBAC plus owner-scoped conversations, bounded history, idempotent execution ledger, SSE response events, and persisted filtered tool-source links. Provider output is buffered before SSE display chunks; not token-level upstream streaming. |
| Canonical Agent runtime | `src/lib/agent/{capabilities,execution-state,identity,runtime,tools,workflows}.ts` | Fixed identity `alaminn-agent` / `alaminn`, closed `general|maya|jara` capability registry, bounded role-filtered history, owner-only explicit memory/knowledge retrieval. Only Jara roles with `ai_tasks.create` receive fixed read-only public lookup tools. No side-effect adapters. |
| Agent control plane | `src/lib/agent/{control-plane,control-plane-audit}.ts`, `docs/agent-platform/CONTROL-PLANE.md` | Local deny-by-default policy, emergency-stop/audit/result bounds, strict finite-limit and research-argument handling, protected-path classification, proposal approval enforcement, fail-closed delegation permissions, and checksummed verification receipts. Only the three existing research tools are executable; disposable SQLite persistence passed, but independent security review and live-environment verification remain pending. |
| Owner-scoped memory | `src/lib/agent/memory.ts`, `/api/v1/admin/ai-chat/memories/**`, `AgentMemoryRecord` | Explicit user-saved memory only; user and canonical identity scope; no automatic chat learning. Export, expiry/retention, correction/versioning, and tenant sharing are incomplete. |
| Private reference knowledge | `src/lib/agent/knowledge.ts`, `/api/v1/admin/ai-chat/knowledge/**`, `AgentKnowledgeDocument` | Separate from memory and existing shared `KnowledgeChunk`; authenticated owner + canonical identity filters; application-level 50-document creation limit; 20–20,000 characters; canonical chat retrieves up to four lexical excerpts with a 1,400-character snippet window plus up to two boundary ellipses. The cap has no concurrency-tested DB constraint. Excerpts are untrusted and sent to the selected provider. No automatic ingestion, tenant sharing, source verification/citation guarantees, export/retention/versioning lifecycle. |
| Existing provider gateway | `src/lib/ai/free-router.ts`, `src/lib/ai/free-providers.ts`, `src/lib/ai/chat-providers.ts` | Existing server-side provider registry/fallback remains the chat/workflow model boundary; the separate opt-in code proposal worker uses fixed-loopback Ollama without fallback. No credentials were read; no provider was called live. |
| Per-turn chat execution | `AgentIdentity`, `AgentExecution`, nullable conversation/message links in both Prisma schemas | Durable chat ledger for owner/thread/capability/request hash/idempotency/state/provider outcome. Synchronous request path, not the workflow queue. Legacy history not bulk backfilled. |
| Durable workflow queue | `src/lib/agent/workflow-queue.ts`, `src/app/api/cron/agent-workflows/route.ts` | `AgentWorkflowJob` references existing `AiTask`; transactional enqueue for canonical chat workflows, generic admin AI-task execution/rerun, and Higher Study proposal/SOP. CAS claim, 5-minute leases, 30-second heartbeats, fencing, bounded retries (maximum 3), and recovery; provider-start marker prevents unsafe repeat after ambiguous outcome. Cron endpoint exists; deployment schedule is not configured/verified. |
| Workflow submission/executor | `src/lib/ai/workflow-executor.ts`; admin AI-task, AI Chat workflow, proposal and SOP routes | Queue worker calls `generateAiTaskDraft`; legacy synchronous helper is deprecated and has no application call sites. Canonical chat workflows require human approval; no external action executes after approval. Generic admin tasks keep existing approval semantics. |
| Existing tasks/approvals | Prisma `AiTask` / `AiApproval`; admin/compatibility/proposal review routes | Canonical drafts are protected from generic mutation/deletion/rerun and requester self-approval is denied through reviewed routes. Approval records a decision only; no exact-action executor exists. |
| Experimental AgentOS | `src/lib/agentos/foundation.ts`, `scripts/agentos-worker.ts`, `AgentOs*` models | Separate narrow status-only SQLite/libSQL experiment; not promoted to the `AiTask` queue or the canonical Agent authorization boundary. |
| Realtime | Next rewrites `/socket.io/umc` to external UMC; `server.js` hands off to Next standalone | No Agent room/event service or replay path was added/verified. |
| Provider schemas/migrations | `prisma/schema.prisma`, `prisma/schema.mysql.prisma`, `prisma/migrations/{sqlite,mysql}/` | Both schemas contain 203 models. Source trees contain 35 SQLite and 32 MySQL migration directories. Counts are repository-only, not applied database state. Six Agent batches are paired; a separate Community/Website Comments/Social Comment Center batch is also paired. SQLite replay passed locally; PR #112 CI passed the MariaDB 11.4 migration/persistence workflow and synthetic recovery fixture. No shared/live DB was changed; deployed provider remains unknown. |
| Tests/build | `tests/unit/agent-*.test.ts`, `tests/integration/agent-*.test.ts`, migration tests and disposable harness | Current commands/results/limits are in `TEST-EVIDENCE-INDEX.md`. Provider behavior is mocked; browser/E2E, deployed MySQL/Agent queue runtime, live provider and deployment acceptance are absent. |
| External references | `docs/combined/EXTERNAL-REPOSITORY-ASSESSMENT.md`, `docs/combined/JARVIS-TOPIC-METADATA-INVENTORY.csv`, `docs/combined/UNIFIED-AGENT-ARCHITECTURE-AND-MIGRATION.md` | Reviewed as bounded references; no external source/package was imported. License/security/owner-approval gates remain. |

## Requirement register

| ID | Requirement / acceptance invariant | Priority | Current slice status | Evidence / remaining limit |
|---|---|---:|---|---|
| ID-01 | One stable canonical ALAMINN identity, not a human login; no separate MAYA/Jara identities | P0 | IMPLEMENTED FOR CHAT/WORKFLOW SLICE | Fixed server ID and idempotent identity helper; cross-channel governance incomplete. |
| CAP-01 | MAYA/Jara are capabilities; capability does not grant permissions | P0 | LOCAL UNIT/INTEGRATION TESTED | Closed registry, fixed read-only Jara tools, workflow capability gate; no cross-channel capability lifecycle. |
| AUTH-01 | Permission-gated chat/data access and owner-scoped state | P0 | LOCAL MOCK + SQLITE TESTED | Routes re-check existing RBAC and owner scopes; full browser/role matrix and MySQL integration not run. |
| EXEC-01 | Idempotent chat-turn ledger with compare-and-set lifecycle | P0 | UNIT-TESTED; ROUTE PERSISTENCE MOCKED | `AgentExecution` is synchronous per-turn state, distinct from queue. No live DB concurrency or provider test. |
| WORK-01 | Durable/recoverable execution for supported existing AI workflow entrypoints | P0 | SQLITE INTEGRATION-TESTED — BOUNDED QUEUE | `AgentWorkflowJob` uses leases/fencing, heartbeat, bounded pre-generation retry and ambiguous-outcome no-retry policy. Does not cover every AI task/channel; external cron schedule and Agent queue runtime on MariaDB remain open (the CI migration/persistence job does not exercise this queue). |
| ROUTE-01 | Reuse existing chat UI/API and provider gateway | P0 | BUILD + TYPECHECK + LOCAL HTTP SMOKE | Existing routes/UI use the existing router. No browser/E2E; buffered response is not token streaming. |
| DB-01 | Additive SQLite migration preserving existing IDs/history | P0 | SQLITE REPLAY-TESTED | Fresh/restored-copy/legacy chat plus knowledge and queue replay; no shared/live DB application. |
| DB-02 | Additive MySQL/MariaDB schema/migration parity | P0 | CI-TESTED ON DISPOSABLE MARIADB 11.4; DEPLOYED STATE UNKNOWN | PR #112 CI passed a historical-state upgrade, fresh-database replay, schema parity and persistence checks; no shared/live migration or production acceptance. |
| MEM-01 | Private owner-scoped memory and knowledge | P0 | PARTIAL — LOCAL SQLITE TESTED | Memory and `AgentKnowledgeDocument` are separate and owner-filtered. Full provenance/citation, export, retention, correction/versioning, tenant sharing, and policy lifecycle are incomplete. |
| APR-01 | Exact human approval for privileged actions; no self-approval | P0 | PARTIAL — DRAFT-REVIEW ONLY | Canonical drafts remain immutable and require a one-shot human decision; requester self-approval is denied. No privileged action follows approval; universal payload-bound approval/executor not implemented. |
| RT-01 | Authenticated Agent realtime and durable replay | P1 | NOT IMPLEMENTED | No Agent Socket.IO room/event path. |
| SEC-01 | Least privilege, prompt-injection resistance, no self-granted authority | P0 | PARTIAL — LOCAL TESTED | Private and external text is untrusted; Jara tool registry is fixed/read-only; no action tools. Adversarial browser and full tool audit remain. |
| SEC-02 | Deny-by-default agent control plane with independent review | P0 | LOCAL UNIT TESTED; REVIEW PENDING | `CONTROL-PLANE.md` records the bounded policy and tests. Protected approval provenance, independent security review, and live authorization verification remain open. |
| OBS-01 | Durable, redacted queue/execution outcomes and operational metrics | P1 | PARTIAL | Queue recovery/completion/failure audit events and chat provider fields exist; unified integrity, metrics, alerting, and retention are incomplete. |
| TEST-01 | Unit/API/security/schema/migration/build/browser evidence | P0 | LOCAL + DISPOSABLE CI CHECKS PASS; ACCEPTANCE PARTIAL | See test index; MariaDB 11.4 migration/persistence and synthetic restore checks passed in CI, but no deployed/live DB, production backup/restore, live provider, browser/E2E, scheduled cron, staging or production acceptance. |
| DEP-01 | Staging/production/backup/restore/provider acceptance only with authorization | P0 | BLOCKED / NOT AUTHORIZED | No live DB, backup, provider, staging, production, schedule, or deployment access. |

## Non-negotiable boundaries

1. Preserve the current branch and every pre-existing change; do not reset, clean, rename, rebase, or switch branches.
2. Do not run a shared/live migration, `db push`, reset, import, production seed, provider probe, deployment, backup/restore, external communication, or scheduled worker without separate explicit authorization.
3. Preserve all existing ALAMINN IDs, relationships, and history. Legacy chat/task rows are not bulk-linked or queued.
4. MAYA/Jara are modes of one Agent, never accounts or independent authorization contexts.
5. The implemented queue reuses existing `AiTask` and adds `AgentWorkflowJob`; it is not a generalized AgentTask/scheduler or a second database/provider/realtime system.
6. Tests use isolated synthetic SQLite and mocked provider behavior; they are not live-system evidence.
7. Keep status partial until every requested implementation and acceptance gate has direct evidence.

## Current gate summary

The local slice contains owner-scoped conversation state, explicit private memories, owner-scoped reference documents, bounded retrieval, fixed read-only Jara tools, and approval-required canonical workflow drafts. Supported AI workflows now use a durable `AiTask`-linked queue with lease recovery/fencing; post-start ambiguity is not retried. Exact-action execution approvals, remaining memory lifecycle, a general Agent scheduler, realtime, provider operation, deployed MySQL/Agent queue runtime, external cron scheduling, browser acceptance, staging/production and production backup/restore remain incomplete or unverified. A disposable MariaDB 11.4 CI migration/persistence/recovery job passed; no live migration or deployment was performed. See `TEST-EVIDENCE-INDEX.md`.
