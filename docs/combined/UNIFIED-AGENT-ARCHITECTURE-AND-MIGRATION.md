# Unified ALAMINN Agent architecture and data-preserving migration plan

**Status:** the full target platform below remains a design proposal. A limited identity-aware Workspace now includes persistent chat, owner-scoped memory/private knowledge, fixed read-only Jara tools, and a durable queue for selected existing AI workflow drafts; these paths have local evidence but the platform is incomplete and not approved for production.
**Decision owner:** ALAMINN owner.

**Governing product requirement:** one persistent canonical ALAMINN Agent identity, runtime, memory, permissions, task governance, communication policy, and audit history. MAYA/Jara and other named features are capabilities or interaction modes under that Agent—not independent assistants, identities, accounts, permission systems, or histories.

> This design note does not authorize schema or live-system changes. Repository-only additive Agent schema/migration files now exist for chat, memory, tool-source links, workflow links, private knowledge and the bounded queue, but were not applied to a shared/live database. The existing database and every user, row ID, relationship, task, conversation, message, and history must be preserved. Any future database or production work requires separate explicit authorization, disposable rehearsals, and verified backup/restore evidence.

## 1. Current evidence and boundary

The repository schemas contain executive `User`, `AiTask`, `AiApproval`, `AuditLog`, `KnowledgeChunk`, an experimental `AgentOsTask` / `AgentOsApproval` / `AgentOsAudit` set, separate messaging `Tenant`, `MessagingUser`, `Conversation`, `ConversationParticipant`, and `Message` models, plus the newer `AgentIdentity`/`AgentExecution`, `AgentMemoryRecord`, `AgentKnowledgeDocument`, `AgentWorkflowJob`, tool-source fields and nullable chat/task links. The experimental AgentOS foundation is isolated from ordinary AI tasks and APIs; it is not a general runtime or universal permission boundary. A separate narrow `AgentWorkflowJob` queue now processes selected existing `AiTask` workflows with lease recovery, but it is not a full platform scheduler and is not deployment-verified. The newer Agent models serve a limited admin Workspace slice only. Messaging identities and executive `User` identities have different relations; do not merge by matching names/email or assume their IDs are interchangeable.

Existing AI, agent, memory, CRM, messaging, task, approval, and integration modules are useful components to map, but none alone proves the requested unified persistent Agent. The current tranche implementation/evidence state is recorded in [`../agent-platform/IMPLEMENTATION-REGISTER.md`](../agent-platform/IMPLEMENTATION-REGISTER.md) and [`../agent-platform/TEST-EVIDENCE-INDEX.md`](../agent-platform/TEST-EVIDENCE-INDEX.md). The experiment's limitations are recorded in [`../AGENTOS_PHASE2_FOUNDATION.md`](../AGENTOS_PHASE2_FOUNDATION.md).

## 2. Non-negotiable identity invariants

1. **One canonical Agent ID** is stable across text, voice, MAYA/Jara capability surfaces, model providers, tasks, tools, and channels. It is not a normal human login and cannot authenticate as an owner.
2. **Capability is not identity.** MAYA, Jara, Jarvis, coding, research, memory, voice, messaging, education, and workflow functions are registered capabilities/modes in one runtime. They do not create independent `User` rows, system accounts, agent-owned credentials, hidden parallel memory, or separate authorization policy.
3. **One policy engine.** Every tool/provider action is checked by the same server-side authorization and owner-approval service. A capability can request a permission but cannot grant or widen it. Denials and approvals are audited.
4. **Owner-scoped state.** Tasks, memory, history, files, relationships, and connectors carry explicit owner/tenant/project scope and classification. Access is least-privilege and checked on every read/write, not just in the UI.
5. **One runtime contract.** Model choice and internal capability routing do not change the Agent's identity, boundaries, or policy. A specialist can return a proposal; only the governed runtime can authorize and execute it.
6. **No implicit side effects.** External messages/posts/calls, public/business-impacting actions, payments, production changes, credential rotation, irreversible actions, and data export/deletion require an explicit owner grant for the specific action. External contact is off by default.
7. **Preserve history.** Existing task/conversation/message records remain where they are unless the owner approves a field-level, reversible migration. Keep original IDs and relationships; map external identities with namespaced references.

## 3. Target architecture

```text
Owner / authenticated ALAMINN user
                |
                v
ALAMINN UI and API (existing auth, CSRF, role/tenant checks)
                |
                v
Canonical Agent identity + one governed runtime
  | identity/profile | policy and approvals | audit | budgets/limits |
  | one capability registry: MAYA/Jara/voice/research/code/etc.        |
                |
       durable task contract / event history
                |
                +--> existing AI/provider adapters (server-side, scoped)
                +--> memory and knowledge adapters (provenance + ACL)
                +--> conversation/messaging adapters (consent + owner gates)
                +--> integrations (typed contracts, encrypted server secrets)
                +--> isolated workers (short-lived scoped credentials, no DB URL)
```

MAYA/Jara can appear as feature entry points or workflow labels in the UI, but all authenticated calls resolve to the same Agent ID and governance service. The visible conversation may have multiple threads and participants; that is not multiple Agent identities. Provider selection/fallback remains internal, policy-logged routing—not a new personality or a way around an approval.

### Main domain records (full-platform target; implementation notes)

| Record | Purpose / safety requirement |
|---|---|
| `AgentIdentity` | One stable system identity for the ALAMINN Agent; separate from owner/user authentication. A fixed identity row/model exists for admin chat with unique slug and runtime upsert; singleton governance across other channels is not implemented. |
| `AgentProfileRevision` | Versioned voice, language, tone, and policy-facing configuration with reviewer, effective time, and rollback. Persona text cannot grant tools/permissions. |
| `AgentCapability` | Internal tool/workflow registry and version; no independent identity, memory, or grants. Each capability declares inputs, outputs, data class, allowed scope, provider, budget, and approval class. |
| `AgentTask` / task events | Durable request, owner, project/tenant scope, capability requests, validated permissions, idempotency key, deadline/budget, status, result, approval references, and append-only events. First map current `AiTask` and `AgentOsTask`; do not duplicate/move rows blindly. |
| `AgentApproval` | Human decision over an exact normalized action payload, target/provider/account, data classification, expiry, one-time nonce/idempotency key, approver, policy version, and result. Approval is not a blanket permission. |
| `AgentMemoryRecord` | Owner-scoped facts/knowledge with source, hash, provenance, confidence, sensitivity, retention, created/updated/retracted versions, and explicit user control/export/deletion. Untrusted retrieved text is data, never system instruction. |
| `AgentExternalReference` | Namespaced external provider IDs that point back to existing ALAMINN owners/threads/tasks without replacing any ALAMINN ID. Unique and revocable; import/export is explicit. |
| `AgentAuditEvent` | Actor (human or canonical Agent), action, target, policy decision, approval, provider result, correlation/idempotency IDs, timestamp, and tamper-detection/checkpoint plan. Log failures must not silently authorize an action. |

The implemented local slice now includes `AgentIdentity`/`AgentExecution`, explicit user memory, separate owner-scoped `AgentKnowledgeDocument`, `AgentWorkflowJob` linked to existing `AiTask`, tool-source JSON, and nullable chat/task links as described in the implementation register. The broader target records in the table remain conceptual, not schema approval or implementation. Reuse or adapt existing `AiTask`, approvals, user/session, knowledge, and messaging structures where safe; the narrow workflow queue is not a second general task system. Existing `AgentOs*` tables remain experimental and separate.

## 4. Permissions and execution policy

- Resolve the authenticated human and their active tenant/project on the server for every operation. Never trust a client-supplied owner, role, tenant, Agent ID, participant, provider account, or room ID.
- Use capability manifests and policy-as-code to define read/write scopes, data sensitivity, output limits, external network targets, and approval requirements. Deny by default; tool adapters receive only task-scoped short-lived grants.
- Separate **proposal**, **approval**, and **execution**. The Agent may draft an email/post/message or plan; an authenticated owner reviews the exact recipient, content, attachments, provider, and time before dispatch. Changes after approval invalidate it.
- Make action execution idempotent where providers support it. If outcome is ambiguous, stop and request operator review; do not blindly resend.
- Require sandboxing and outbound allow-lists for untrusted code and retrieval. No production database credential, operator SSH credential, or long-lived provider secret is ever given to a model/skill/worker.
- Treat external repository code, skill prompts, source pages, files, and user-provided content as untrusted input. Prevent prompt injection from changing policy or granting capabilities.
- Provide owner kill switch, per-capability disablement, rate/budget ceilings, consent revocation, retention policy, and auditable manual recovery.

## 5. Non-destructive migration sequence

No phase below authorizes access to a live environment. A separately approved read-only discovery and staging plan must precede any migration.

### Phase A — repository/schema inventory

1. Document every current database provider, schema, migration history, model owner/tenant relations, session type, task state, and data retention rule. Runtime provider and deployed schema remain unverified.
2. Build a field-level map for executive `User`, messaging `MessagingUser`, `Conversation`/`Message`, `AiTask`/`AiApproval`, `KnowledgeChunk`, `AgentOsTask` and integrations. Identify duplicate-looking records without merging.
3. Capture baseline counts, key/foreign-key/nullability constraints, checksums or stable sampled invariants on a **disposable copy** only; classify sensitive data and define retention.
4. Produce a written owner-reviewed decision on whether existing tables can be adapted or new additive tables are essential.

### Phase B — additive design and validation

1. For any additional full-platform data structure, create a reviewed schema-only additive proposal: no rename/drop, no destructive default, no ID rewrite, no cascade behavior that deletes user history, no automatic identity merge, no hidden backfill. The limited Agent Workspace migrations (chat, memory, knowledge, and queue) already exist in-repository and were replayed only on disposable SQLite; they remain unapplied to shared/live data.
2. Validate provider-specific SQL, indexes, constraints, transaction/locking behavior, and ORM mappings against disposable SQLite and MySQL/MariaDB. SQLite success is not MySQL proof.
3. Add constraints only after checking existing rows on a disposable copy. Test duplicate IDs, orphan references, null ownership, mixed tenant access, concurrent claims, retry, expiry, cancellation, approval replay, and rollback.
4. Keep any singleton Agent identity creation explicit/idempotent and separable from existing user bootstrapping. The Agent cannot be an admin account or inherit owner permissions.

### Phase C — compatibility and opt-in backfill

1. Deploy no migration until owner approval, verified restorable backup, exact target/provider/schema identified, a disposable rehearsal and rollback plan are independently reviewed.
2. If mapping is approved, use namespaced external IDs and additive nullable references. Preserve original records/IDs; run deterministic, idempotent, resumable chunks with per-row reports and no overwrite on ambiguity.
3. Verify pre/post row counts, relationship invariants, ownership isolation, history ordering, referential integrity, and audit records. Mismatches stop the migration; never auto-resolve by email/name.
4. Start with read-only/shadow use behind a feature flag. Writes and external provider access remain disabled until acceptance and owner approval.

### Phase D — rollout and rollback

- Enable a single low-risk read-only capability first; test one tenant/owner in staging with synthetic data. Add internal task execution only after lease/retry/idempotency and audit gates pass.
- Add memory writes only after provenance, access-control, export, retention, correction, and deletion tests pass. Add external communications last, with exact-action human approval and provider sandbox verification.
- Rollback first disables the feature flag/producers and isolates workers while retaining audit/task/data rows. Do not drop tables, reset databases, or overwrite post-backup data as a default rollback. Restore is a separate owner-approved recovery operation after a verified rehearsal.

## 6. Deployment and operational acceptance gates

The active topology, DB provider/version, reverse proxy, TLS termination, secrets manager, backup target, restore readiness, and process manager are **unknown**. See [`DEPLOYMENT-BASELINE.md`](DEPLOYMENT-BASELINE.md). No deployment commands belong in this proposal.

Before any owner-approved rollout, require: exact release and schema identity; reviewed migration and drift; isolated dependency/build/security checks; private network boundaries; TLS; trusted-proxy configuration; encrypted server-side secrets; worker egress allow-list; resource quotas; readiness/liveness; redacted audit logs; verified backup and restore; staged upgrade and previous-artifact rehearsal; route/role/tenant browser tests; an owner-approved maintenance window and change plan. CI approval is not a substitute for these controls.

## 7. Acceptance matrix for the eventual single Agent

| Gate | Evidence required |
|---|---|
| Identity uniqueness | Exactly one canonical Agent ID across text, voice, MAYA/Jara modes, channels, tasks, and provider routing; no independent assistant account or identity. |
| Owner isolation | Cross-user and cross-tenant negative tests for memory, tasks, files, conversations, exports, provider connections, and all tool routes. |
| Authority | Agent cannot self-grant; revocation immediately blocks cached/session/tool grants; every privileged action requires a payload-bound approval. |
| Persistence/reliability | Durable task state, atomic claim/lease, crash recovery, idempotent retries, ambiguous-provider-outcome manual review, audit ordering/integrity. |
| Memory | Source/provenance/confidence/retention, correction/retraction, export/deletion, prompt-injection isolation, no implicit raw-chat ingestion. |
| Communication | Consent, participant/group boundaries, owner-approved external sends, exact content/target approval, provider sandbox/duplicate handling, audit and revocation. |
| Data compatibility | Existing IDs/relationships/history preserved; additive migration replay; row/relationship invariants; SQLite and MySQL evidence; no destructive schema operation. |
| Deployment | Reproducible build, route/browser coverage, staging provider tests, backup/restore/rollback rehearsal, owner-authorized release record. |

The full-platform gates remain **NOT VERIFIED** or **BLOCKED** as applicable. The limited chat, memory/private-knowledge and selected-workflow queue slices have separate local evidence in the implementation register; that does not satisfy full memory lifecycle, payload-bound action approval/execution, general scheduler, deployed cron, realtime, live provider, MySQL/MariaDB, staging, or production acceptance. This architecture document remains a proposal, not full-platform acceptance evidence.
