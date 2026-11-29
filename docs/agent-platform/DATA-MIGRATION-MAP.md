# Agent data and migration map

**Status:** additive Agent schemas/migrations exist in the repository; SQLite replay passed locally, and PR #112 CI passed its disposable MariaDB 11.4 migration/persistence fixture. No migration has been applied to any shared/live database. No live database, deployed migration history, externally supplied backup, or deployment was accessed. Existing IDs, relationships, and history must remain unchanged.

## Existing records and ownership boundaries

| Existing model/table | Current role | Compatibility rule |
|---|---|---|
| `User` / `AdminSession` | Human admin account and revocable authenticated session | Remains the human authorization source. Never create an Agent account or copy messaging users into it. |
| `AiTask` / `AiApproval` | Workflow request, draft output, reviewer and decision | Keep existing rows/statuses. Supported queue jobs reference `AiTask`; they do not replace task history or authorize side effects. |
| `AiChatConversation` / `AiChatMessage` | Existing persistent chat threads and messages | Preserve every existing ID, owner, title, setting, timestamp and message. New identity/execution/tool-source links remain nullable where required for legacy history. |
| `AgentIdentity` / `AgentExecution` | One fixed canonical identity and per-turn chat lifecycle/idempotency ledger | New runtime links are additive; no legacy chat bulk backfill. The execution ledger is not the workflow queue. |
| `AgentMemoryRecord` | Explicit user-saved memory associated with the fixed Agent identity | Owner comes only from the authenticated human; no automatic conversation extraction or cross-user memory access. |
| `AgentKnowledgeDocument` | User-supplied private reference material, separate from memory and shared `KnowledgeChunk` | Each document stores both `userId` and canonical `agentIdentityId`; retrieval queries both. No shared/global fallback or `KnowledgeChunk` migration. |
| `AgentWorkflowJob` | Durable lease/attempt record linked to an existing `AiTask` | Job and new task/rerun state are written transactionally. Existing tasks have no synthesized jobs/backfill. Recovery avoids retry after provider generation is marked started. |
| `Document` / `KnowledgeChunk` | Existing general documents/chunks with incomplete Agent ACL/provenance contract | No inferred owner or citation backfill; not used by canonical Agent retrieval. |
| `AgentOsTask` / `AgentOsApproval` / `AgentOsAudit` | Experimental narrow status task and HMAC audit foundation | Do not rename, drop, populate, or silently promote. It remains separate from the `AiTask`-backed workflow queue. |
| `Tenant`, `MessagingUser`, UMC `Conversation` / `Message` | Separate messaging identity and tenant graph | No name/email/ID merge with executive `User`, AI chat, memory, or canonical Agent. Preserve tenant-specific IDs/history. |
| `AuditLog` | Existing human/system audit trail | Queue recovery and completion add bounded audit events without prompts or secrets. Keep existing audit semantics. |

## Implemented additive migration batches (repository only)

Six timestamped migration batches are paired across SQLite and MySQL source trees:

1. `20261127120000_canonical_agent_runtime`: fixed `AgentIdentity`; nullable conversation identity/capability fields; `AgentExecution` with owner, thread, capability, request hash, idempotency key, status, requested/actual provider/model, safe error code and timestamps; nullable `AiChatMessage.executionId`.
2. `20261127130000_agent_memory`: `AgentMemoryRecord` scoped to user and canonical identity. No chat/document backfill.
3. `20261127140000_agent_tool_sources`: nullable JSON `AiChatMessage.toolSources` for validated HTTPS links from the read-only research tools.
4. `20261127150000_agent_workflows`: nullable identity/capability/conversation links on `AiTask`; old tasks remain unlinked.
5. `20261127160000_agent_knowledge`: `AgentKnowledgeDocument` with authenticated owner FK, canonical identity FK, title, user-provided source label/language, bounded text content and timestamps. Existing `KnowledgeChunk` rows are untouched.
6. `20261127170000_agent_workflow_queue`: `AgentWorkflowJob` with task FK, status/attempt limits, requested provider/model/tier, lease token/expiry, provider-start marker, safe error code, and timestamps. Existing tasks are not backfilled or automatically queued.

The queue uses an existing `AiTask` as business record and a separate job row for recoverable execution. It does not introduce a general `AgentTask` model, and completed/failed jobs retain audit state until their task is removed according to existing task policy. The current canonical Agent route keeps generated drafts behind human review; generic admin AI task routes retain their pre-existing `approvalRequired` semantics.

### No-backfill and preservation policy

- The migration does not create the canonical row; authorized server code idempotently ensures it.
- Do not attach legacy chats, messages, tasks, documents, or `KnowledgeChunk` rows to the Agent in bulk.
- Do not create queue jobs for historical tasks or infer user/tenant ownership from names, emails, provider credentials, or paths.
- No migration reassigns users, merges messaging histories, copies third-party/Jarvis records, or changes existing IDs.
- FK actions preserve the intended behavior: owner-owned memory/knowledge follows its user FK; legacy chat/task links remain optional; workflow job rows follow the linked task's delete action. Review all provider SQL independently before any authorized use.

## Migration invariants and verification

- Both provider schemas declare the new models/scalar fields, indexes, relations and delete actions using provider-appropriate types.
- Only additive tables, nullable links, defaults, indexes and foreign keys are included in these Agent batches. No `DROP`, `TRUNCATE`, ID rewrite, broad cascade into existing chat history, or `db push --accept-data-loss` is part of this work.
- `python3 tests/migrations/sqlite_replay.py` passed fresh replay, restored-copy upgrade, synthetic legacy-chat/message preservation, private knowledge checks and queue migration replay with integrity/FK assertions.
- Both Prisma schemas validate; SQLite Prisma Client generation succeeded locally. Validation/client generation alone do not establish engine compatibility.
- GitHub Actions for PR #112 passed the disposable MariaDB 11.4 migration/persistence job: it upgraded a synthetic historical state, applied the remaining migration history, checked catalog parity, ran persistence tests, repeated the history from an empty database, and restored a synthetic dump into a restricted scratch database. This is CI fixture evidence only; no shared/live or deployed database was accessed or changed, and it does not establish the active provider or production recovery readiness.
- Production migration requires separate written owner authorization, exact provider/version/schema identity, reviewed drift, verified restorable backup, isolated rehearsal, and rollback plan.

## Provider migration paths

| Provider | Prisma schema | Source migration directories | Evidence / limit |
|---|---|---|---|
| SQLite/libSQL | `prisma/schema.prisma` | 21 directories under `prisma/migrations/sqlite/`; six Agent batches listed above | Disposable fresh/restored-copy/legacy replay passed. No shared/live DB use. |
| MySQL/MariaDB | `prisma/schema.mysql.prisma` | 18 directories under `prisma/migrations/mysql/`; paired source batches listed above | PR #112 GitHub Actions passed MariaDB 11.4 history upgrade, empty-database replay, schema parity, persistence and synthetic backup/restore checks. CI only; no shared/live DB use or deployed-provider evidence. |

One additional paired `20261202000000_first_party_community_comment_centers` batch adds Community, Website Comments and Social Comment Center tables; it is separate from the six Agent batches listed above. Both schemas currently contain 162 Prisma `model` blocks and zero Prisma `enum` blocks. Source directory/model counts do not identify any deployed provider, applied migration history, active schema, or live data.
