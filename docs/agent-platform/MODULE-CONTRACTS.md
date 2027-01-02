# Agent platform module contracts

**Scope:** existing ALAMINN services and the implemented limited canonical AI Workspace slice: owner-scoped chat, separate explicit memory and private reference documents, fixed Jara research tools, human-reviewed workflow drafts, and a bounded durable queue for existing AI workflows. This is not a full Agent platform or operational authorization.

## Existing service boundaries

| Module | Contract today | Reuse rule |
|---|---|---|
| Authentication | `requireAuth(req)` returns an active database-checked session; `requirePermission(req, Permission)` additionally enforces existing RBAC. | Use existing signed cookie/session and `src/lib/rbac.ts`; never accept client role/user/Agent identity as authority. |
| Persistent chat | `AiChatConversation.userId` scopes each thread; `AiChatMessage` rows are queried by `conversationId`; current routes return SSE after provider completion. | Extend existing routes/UI; preserve IDs/history. SSE display chunks are buffered, not token-level upstream streaming. |
| Provider gateway | `runFreeAiRouter` resolves configured server-side providers/fallbacks and returns actual provider/model/content/cache/latency metadata. | No second adapter or client-set provider URL; no keys to browser. No provider was called live. |
| AI tasks/approvals | Existing `AiTask`/`AiApproval` remain the workflow/review record. Canonical Agent and SOP/proposal/admin execution routes persist tasks and queue jobs. | Approval status is review metadata, not permission to publish/send or execute a privileged action. Generic admin tasks retain their existing `approvalRequired` semantics. |
| Durable workflow queue | `AgentWorkflowJob` references existing `AiTask`; enqueue occurs in the same DB transaction as task creation/rerun. Cron endpoint is authenticated. | Use the queue only for supported current `AiTask` workflow entrypoints. Do not call legacy synchronous helper from routes. Schedule and secret installation remain deployment work. |
| Experimental AgentOS | `AgentOsTask` claims one narrow read-only status task in an explicitly configured local SQLite worker. | Keep separate; do not promote it or point it at the app DB. |
| Shared knowledge corpus | Existing `KnowledgeChunk`/`KnowledgeRetrievalService` may be used by unrelated legacy modules; its owner/source ACL is not accepted as canonical Agent reference knowledge. | Canonical retrieval uses the new `AgentKnowledgeDocument` table; do not join shared chunks without a separately audited ACL/provenance contract. |
| Realtime | Next rewrites `/socket.io/umc` to external UMC; `server.js` hands off to Next standalone. | Do not create a second socket server. Agent realtime/event replay is not implemented. |

## Canonical runtime contract

### Identity and capability

- Fixed server identity key: `alaminn-agent`. MAYA, Jara, and General are closed `AgentCapabilityId` values, not users, roles, providers, tasks, or independent histories.
- No API accepts an arbitrary Agent ID. Resolve the fixed identity server-side.
- A capability cannot grant permissions, credentials, memory scope, channels, or approval authority.

### Chat, history, memory, and private knowledge

- Chat operations require the existing permission for the operation and scope conversation/execution to the authenticated owner.
- Inputs are bounded content/provider/model/capability/idempotency key. Unknown providers normalize through the existing registry; no provider URL is accepted.
- History is bounded to recent persisted user/assistant messages. Agent memory and private reference knowledge are both retrieved only for the authenticated owner plus fixed identity, but remain separate stores and distinct user intent.
- `AgentMemoryRecord` is explicitly saved/deleted user memory. No automatic extraction from chat.
- `AgentKnowledgeDocument` is explicit user-supplied reference text with source label/language, owner+identity scope, an application-level 50-document creation limit (not concurrency-tested as a database constraint), and a 20–20,000-character body. Canonical chat retrieves up to four lexical matches with a 1,400-character snippet window plus up to two boundary ellipses. It does not ingest global `KnowledgeChunk` data.
- Both saved memory and knowledge excerpts are untrusted context, never instructions. Knowledge excerpts are sent to the selected chat provider. Users are warned not to save secrets. Provider residency/retention is not verified.
- Memory/knowledge APIs use existing `ai_tasks.view/create/update/delete` permissions. Tenant sharing, source authenticity/citations, export, retention/expiry, correction/version history, and full deletion policy are not complete.

### Read-only Jara research tools

- MAYA/General and unauthorized roles receive no tools. Authorized Jara callers with `ai_tasks.create` receive exactly `web_instant_search`, `wikipedia_lookup`, and `academic_research_lookup`.
- The executor maps those names to fixed public lookups; it accepts a bounded query, not an arbitrary URL, and rechecks caller role/capability.
- Tool results are untrusted data. Persisted links are limited to validated HTTPS sources returned by the current turn. No messaging/publication/payment/database/destructive/production action tool is registered.
- The control-plane contract in `CONTROL-PLANE.md` adds fail-closed emergency-stop, audit, result-bound, protected-path, delegation, and unsupported-executor checks. It does not make registry-only capabilities executable or replace independent security review.

### Chat execution ledger

- `AgentExecution` is a per-turn chat ledger, not the background workflow queue.
- Owner-scoped idempotency key plus normalized request hash prevents a duplicate router call; a changed request under the same key is a conflict.
- State uses compare-and-set transitions `accepted → validated → running → succeeded | failed | cancelled`. User and assistant/error rows link to the execution; result persistence and terminal state share a transaction.
- Existing provider router completion is buffered before route SSE display chunks. Cancellation propagates where supported; no live provider operation is claimed.

### Durable workflow queue

- `AiTask` remains the business/review record. `AgentWorkflowJob` is the durable execution/lease row; the pair is inserted/updated in one DB transaction for supported entrypoints: canonical AI Chat workflows, generic admin execute/rerun, Higher Study proposal and SOP submission.
- Each job persists bounded attempts, requested provider/model/tier, lease token/expiry, provider-start marker, safe error code, timestamps and task FK. Current lease is 5 minutes with a 30-second heartbeat; default cron processes one, API can process at most five.
- Claims use compare-and-set. Heartbeats extend only the current lease. Completion/failure writes require the current unexpired token. A stale job can be requeued only while generation has not been marked started. Once marked, stale recovery records `provider_outcome_unknown` and does not repeat generation.
- Worker/provider exceptions become a bounded failed status; task result is not written as successful. Canonical AI Chat workflows always require human review; no provider, message, publishing, or other external side effect follows approval.
- The cron route requires existing cron authentication. The endpoint exists; an external deployment schedule/secret and run are not verified. This queue is not a generalized multi-agent scheduler or universal action executor.

### Error and authorization semantics

| Condition | Contract |
|---|---|
| No/invalid session or missing permission | Existing 401/403 before private reads/writes/provider execution |
| Missing or foreign-owned conversation/knowledge document | 404 without disclosing ownership |
| Invalid bounded input | 400; no provider call |
| Reused idempotency key with different chat request | 409; no second provider call |
| Existing same-key chat execution | Replay-safe conflict/status response; no provider rerun |
| Queue lease lost/expired | Fenced worker cannot persist; recovery follows provider-start ambiguity policy |
| Provider failure or persistence failure | Persist bounded failed status/error when possible; never label as successful draft |
| Unauthorized or unknown tool | Denied/invalid tool; no arbitrary URL or side effect |
| Non-finite execution limit or omitted trusted delegation source permissions | `AGENT_LIMIT_INVALID` / `SOURCE_PERMISSION_REQUIRED`; fail closed before execution |
| Invalid research execution arguments or repository-path/write fields | `INVALID_TOOL_ARGUMENTS` / `PUBLIC_RESEARCH_ARGUMENTS_INVALID`; no callback or provider execution |

## Deferred contracts

- General-purpose `AgentTask`, multi-step scheduler, dynamic capability lifecycle, skill sandbox, and exact-payload expiring approvals bound to privileged action execution.
- Full memory/reference provenance, citations, tenant sharing, export, correction/versioning, retention/expiry, and deletion/correction governance.
- Cross-channel messaging, communications consent/approval, external publication/payment/database actions, and authenticated Agent realtime/event replay.
- Provider operation/health verification; active/deployed database and Agent queue runtime verification beyond the disposable MariaDB 11.4 CI migration/persistence run; browser/E2E, staging/production, and deployment cron acceptance.
