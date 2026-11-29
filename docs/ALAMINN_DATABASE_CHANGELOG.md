# ALAMINN DATABASE CHANGELOG

> **Current status:** Repository-only canonical Agent schema/migration changes exist for chat, explicit memory, tool-source links, workflow links, private knowledge and the bounded workflow queue; they were replayed on disposable SQLite. No migration was applied to any shared/live database. This changelog separates repository DDL from database application; it grants no migration authorization.
>
> The 2026-11-10 schema-count baseline is historical. Current tranche evidence and limits are recorded in `docs/agent-platform/DATA-MIGRATION-MAP.md` and `docs/agent-platform/TEST-EVIDENCE-INDEX.md`. Any shared/live migration requires separate approval, exact target/provider identification, reviewed drift, a restorable backup, isolated rehearsal and rollback plan.
> Related: `docs/DATABASE-MIGRATION-GUIDE.md`, `docs/audit/DATABASE_AND_MIGRATION_REVIEW.md`,
> `prisma/migrations/README.md`.

---

## 0. Historical baseline snapshot (2026-11-10)

| Field | Value |
|---|---|
| ORM | Prisma 6.19.0 |
| Primary schema | `prisma/schema.prisma` — **85 models**, SQLite/libSQL default (`@prisma/adapter-libsql`) |
| MySQL variant | `prisma/schema.mysql.prisma` — parity enforced by `tests/unit/schema-parity.test.ts` |
| Migrations | `prisma/migrations/sqlite/` × 6, `prisma/migrations/mysql/` × 4 + `00000000000000_mysql_initial` |
| Un-applied experimental slice | `AgentOsTask`, `AgentOsApproval`, `AgentOsAudit` migrations exist in-tree; per `docs/AGENTOS_PHASE2_FOUNDATION.md` **not applied to any existing database**; applying requires the migration safety procedure + separate approval |
| Audit-mode changes | **NONE** |

### Baseline model families (for reference)

`User/Contact/Organization/Inquiry/Opportunity/Partnership/StudentReferral/Task/Note/
NewsletterSubscriber/Project/Article/Resource/ImpactRecord/CaseStudy/AiTask/AiApproval/
AuditLog/SystemHealth/MeetingRequest/AnalyticsEvent/Document/KnowledgeChunk/Notification/
Setting/MediaAsset` · HigherStudy* (30+) · EnglishLearning* (11) · Social* (13) ·
`KitDocument/SeoAudit/EmailCampaign/EmailDelivery/SupportConversation/SupportMessage` ·
`AgentOs*` (3, experimental).

---

## Change log (future entries appended here)

Format per entry: **date · phase · change · migration id · evidence · rollback**.

| Date | Phase | Change | Migration | Evidence (tests) | Rollback |
|---|---|---|---|---|---|
| 2026-11-27 | Canonical Agent Workspace data slice (partial) | Six additive batches: `AgentIdentity`/`AgentExecution`, explicit `AgentMemoryRecord`, tool-source links, nullable `AiTask` workflow links, owner-scoped `AgentKnowledgeDocument`, and `AgentWorkflowJob`; no legacy backfill. No shared/live DB application. | `20261127120000_canonical_agent_runtime` through `20261127170000_agent_workflow_queue` in both SQLite and MySQL migration trees | SQLite fresh/restored-copy/legacy-chat, knowledge and queue replay passed; both Prisma schemas validated; MySQL/MariaDB engine replay unavailable. See `docs/agent-platform/TEST-EVIDENCE-INDEX.md`. | No database rollback is applicable because no DB was changed. Any repository revert needs reviewed code/schema/migration changes as a unit and is outside this changelog’s live DB scope. |

### Broader target work beyond the implemented slice (not implemented/applied) — see `ALAMINN_TARGET_ARCHITECTURE.md`

The proposed names below describe full-platform additions. They do not mean the narrower `AgentMemoryRecord`, `AgentKnowledgeDocument`, or `AgentWorkflowJob` slice is absent; that slice is listed above and in `docs/agent-platform/DATA-MIGRATION-MAP.md`.

| Phase | Planned models (namespaced, additive) |
|---|---|
| 3 — AgentOS | `Agent`, `AgentTemplate`, `AgentSkill`, `AgentTool`, `AgentToolGrant`, `AgentToolOutput`, `AgentOsTask` (extends experimental), `AgentOsApproval` (promote placeholder), `AgentOsAudit` (keep) |
| 4 — Memory/Knowledge | `MemoryRecord`, `MemoryFact`, `MemoryHandoff`, `MemoryAudit`, `KnowledgeIngestJob`, `KnowledgeLink`, `DocumentVersion`, optional embedding column (pending sign-off) |
| 5 — Marketing | `SeoKeyword`, `SeoRank`, `SeoBacklink`, `SeoCompetitor`, `SeoSiteAudit`, `MarketingCampaign` (view-level union) |
| 6 — Communication | `CommConversation`, `CommMessage` (mapping views), `CommRoutingRule`, `CommConsent`, `CommTemplate` |
| 7 — Automation | `WorkflowDefinition`, `WorkflowRun`, `WorkflowStepRun`, `WorkflowRetry` |

Rules for every future entry:
1. Add to **both** schema files; schema-parity test must pass.
2. Rehearse on a disposable copy; compare rows/constraints.
3. Verify restorable backup before apply (see `ALAMINN_DEPLOYMENT_RUNBOOK.md` §5).
4. Separate approval for applying to any live DB (existing DBs only).
5. Rollback instructions written **before** the migration is applied.

---

## Current status report

| Field | Value |
|---|---|
| **Completed work** | Additive canonical chat, memory, tool-source, workflow-link, private-knowledge, and workflow-queue models/links plus paired SQLite/MySQL migration files exist in the repository; both Prisma schemas validate; SQLite fresh/restored-copy/legacy-chat/knowledge/queue replay passes. |
| **Pending work** | MySQL/MariaDB engine replay; review/acceptance of the full platform's additional data requirements; any shared/live migration requires a separate authorized plan. |
| **Blockers** | Docker/MySQL/MariaDB server/CLI are unavailable in the workspace. Active database/provider/history and live state are unknown. No owner authorization for live operations was supplied. |
| **Security concerns** | Do not apply repository migrations against a shared/live database without exact target/provider identification, drift review, independently verified restorable backup, isolated rehearsal, rollback plan and owner approval. Preserve existing IDs/history; no bulk backfill. |
| **Files changed** | Repository schema, migration, runtime, API/UI and test changes are recorded in the active worktree; see `docs/agent-platform/IMPLEMENTATION-REGISTER.md`. |
| **Tests executed** | `python3 tests/migrations/sqlite_replay.py`; `node scripts/prisma-generate.mjs validate sqlite`; `node scripts/prisma-generate.mjs validate mysql`; SQLite schema/client parity plus the unit/integration/disposable suites, as indexed in `docs/agent-platform/TEST-EVIDENCE-INDEX.md`. |
| **Test results** | SQLite fresh/restored-copy/legacy-chat replay passed; both schemas validated. MySQL/MariaDB runtime replay not run. No shared/live database was read or modified. |
| **Rollback instructions** | No database state was created or changed, so there is no DB rollback to run. Do not delete live data or treat reverting SQL as a safe production rollback; follow an owner-approved recovery plan if future rollout occurs. |
