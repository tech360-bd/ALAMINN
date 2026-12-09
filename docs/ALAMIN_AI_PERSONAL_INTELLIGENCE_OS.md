# Alamin AI Personal Intelligence & Life Operating System — Architecture & Verification Reference

## 1. Executive Summary & Architectural Principle

Alamin AI has been architected inside **ALAMINN (`tech360-bd/ALAMINN`)** as a persistent, privacy-preserving **Personal Intelligence & Life Operating System** built around ALAMINN's single canonical agent identity (`alaminn-agent`), without creating a competing application, duplicate CRM, duplicate AI provider registry, or disconnected memory database.

Core architectural invariant:
- **Memory, Knowledge, Accountability, and Inference are strictly separated layers.** Changing, rotating, or disabling any LLM inference provider (`unorouter`, `openrouter`, `gemini`, `groq`, `deepseek`, etc.) **never** erases or alters `PersonalMemoryItem`, `AgentKnowledgeDocument`, `MeetingSession`, or `AccountabilityCommitment`.

---

## 2. Distributed Utho Linux VPS Deployment Model

| Layer | Host / Device | Role & Boundaries |
| --- | --- | --- |
| **Control Plane & Persistence** | **Utho Linux VPS** (`https://alaminn.info`, CPU-first Node.js + MySQL/MariaDB) | Hosts Next.js 16 app, RBAC auth, AES-256-GCM encrypted Personal Memory, Private Knowledge Hub, Meeting Segment/Summary store, Accountability Engine, Audit Logs, and Remote Web MCP Server (`/api/v1/mcp`). **Assumes zero local GPU hardware.** |
| **Mobile Companion Layer** | Phone Browser / Approved Companion App | One-tap consent-verified voice & meeting capture, reminders, daily briefings, and quick commitment approvals via HTTPS or scoped `mcp_live_` token. *(Truthfulness rule: mobile web browsers pause capture when OS suspends tabs; continuous background capture requires a native/PWA foreground companion).* |
| **Laptop Companion Layer** | Local Developer / Executive Machine | Connects outbound to `POST https://alaminn.info/api/v1/mcp` using a scoped, revocable `mcp_live_` credential. *(Truthfulness rule: the cloud VPS never claims direct control over a local laptop without an explicitly installed and user-authorized local companion).* |
| **External Inference & STT** | Configured Providers (`src/lib/ai/*`) | Used strictly for approved language inference and optional opt-in Whisper audio transcription (`providerSharingLog` recorded; raw audio discarded after transcription by default). |
| **Optional GPU Worker** | Future Dedicated Node (Optional) | Decoupled behind provider/STT interfaces; never required for Utho VPS operation. |

---

## 3. Core Subsystem Architecture (12 Independent Components)

1. **Identity & User Context (`src/lib/agent/identity.ts`)**: Single canonical `alaminn-agent` record (`AgentIdentity`) + strict `userId` RBAC ownership.
2. **Personal & Episodic Memory (`src/lib/personal-intelligence/memory-engine.ts`)**: 10 structured memory types (`personal_preference`, `person_relationship`, `project_organization`, `decision_rationale`, `meeting_episode`, `business_knowledge`, `procedure_workflow`, `task_commitment`, `pending_question`, `future_reminder`).
3. **Epistemic Guardrail Layer**: Separates `fact`, `user_instruction`, `model_summary`, `inferred`, and `unconfirmed_suggestion`. Model-inferred items **cannot** enter or promote to `fact` (`verifiedByUser = true`) without explicit human confirmation.
4. **AES-256-GCM Field Envelope (`src/lib/personal-intelligence/crypto-envelope.ts`)**: Encrypts personal memory content and meeting summaries at rest (`v2:` / `v2d:` HKDF envelopes).
5. **Private Knowledge Hub (`src/lib/agent/knowledge.ts`)**: Deterministic Bangla (`bn`) and English (`en`) chunked retrieval independent of external vector SaaS lock-in.
6. **Consent-Verified Meeting Intelligence (`src/lib/personal-intelligence/meeting-intelligence.ts`)**: Blocks unconsented capture (`CONSENT_REQUIRED`), provides visible recording indicator + instant stop, segments Bangla & English transcripts without inventing speaker identities, and extracts decisions/commitments/risks/questions with exact `segmentIds` provenance.
7. **Closed-Loop Accountability Engine (`src/lib/personal-intelligence/accountability-engine.ts`)**: Full lifecycle (`captured -> understood -> confirmed/scheduled -> reminded -> closed`), links confirmed items to ALAMINN CRM `Task` records, fires `Notification` reminders, generates daily/weekly briefings, never auto-completes overdue items, and requires concrete `completionEvidence` before closing.
8. **Remote Web MCP Server (`src/lib/personal-intelligence/mcp-server.ts` & `src/app/api/v1/mcp/route.ts`)**: JSON-RPC 2.0 Streamable HTTP endpoint (`2024-11-05`) with scrypt-hashed `mcp_live_` bearer tokens, per-client read/write scopes, `owner_only` isolation, sliding-window rate limits, and instant revocation.
9. **Safe Agent Execution Timeline (`src/lib/personal-intelligence/safe-timeline.ts`)**: Replaces all user-facing hidden Chain-of-Thought displays with auditable tool selections, sanitized inputs, source references, durations, and approval status.
10. **Emergency Execution Stop**: Durable kill-switch (`Setting` key `alamin.pi.emergency_stop`) that immediately halts autonomous agent turns and MCP write tools (`HTTP 423`) while preserving read-only inspection and data export.
11. **Hardware, Geodesic & Deliverable Workstation (`src/lib/ai/alamin-ai-modules.ts`)**: Clean-room SVG circuit pinout solver, 3D geodesic radar, and `.md`/`.csv` deliverable synthesizer.
12. **Privacy Export & Right-to-Erasure (`src/lib/personal-intelligence/privacy-governance.ts`)**: Owner-scoped JSON export bundle (`alaminn.personal-intelligence.export.v1`) and confirmation-gated vault purge (`DELETE_MY_PERSONAL_INTELLIGENCE`).

---

## 4. Database Schema Additions (Dual SQLite + MySQL Parity)

Added identically across `prisma/schema.prisma` (SQLite) and `prisma/schema.mysql.prisma` (MySQL/MariaDB) with additive-only migrations in `prisma/migrations/{sqlite,mysql}/20261209000000_personal_intelligence_os/migration.sql`:

- `PersonalMemoryItem` — Encrypted content, `memoryType`, `epistemicKind`, `verifiedByUser`, `accessScope`, `retentionPolicy`, `expiresAt`, `correctionHistory`.
- `MeetingSession` — `consentVerified`, `consentNote`, `audioRetained` (default `false`), encrypted `summaryEncrypted`, structured provenance JSON (`extractedDecisions`, `extractedRisks`, `extractedQuestions`), `providerSharingLog`.
- `MeetingSegment` — Ordered speaker-labeled (`Speaker 1` / neutral, never fabricated) `bn`/`en`/`mixed` segments with millisecond offsets.
- `AccountabilityCommitment` — Closed-loop `stage`, `requiresConfirmation`, `ambiguityNote`, `dueAt`, `reminderAt`, `snoozedUntil`, `completionEvidence`, `sourceSegmentIds`, optional `linkedTaskId` (`Task`).
- `McpClientCredential` — `tokenPrefix`, scrypt `hashedSecret`, `scopes`, `allowedProjectIds`, `rateLimitPerMin`, `status` (`active` | `revoked`), `revokedAt`.

---

## 5. API & Remote MCP Contracts

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET/POST /api/v1/admin/alamin-ai` | Admin Session RBAC (`ai_tasks.*`) | Canonical agent execution turn (returns `executionTimeline`, never private CoT) + Emergency Execution Stop toggle. |
| `GET/POST/PATCH/DELETE /api/v1/admin/alamin-ai/memory` | Admin Session RBAC | Structured encrypted Personal Memory CRUD, explicit fact confirmation, and retention/deletion. |
| `GET/POST/DELETE /api/v1/admin/alamin-ai/meetings` | Admin Session RBAC | Consent-verified meeting start/stop, Bangla/English transcript & opt-in audio analysis, deletion. |
| `GET/POST/PATCH /api/v1/admin/alamin-ai/commitments` | Admin Session RBAC | Closed-loop commitments, daily/weekly executive briefings, CRM `Task` sync, evidence-gated completion. |
| `GET/POST/DELETE /api/v1/admin/alamin-ai/mcp-clients` | Admin Session RBAC (`integration_settings.*`) | Issue once-shown `mcp_live_` tokens, inspect scopes, and revoke credentials immediately. |
| `GET/POST /api/v1/admin/alamin-ai/privacy` | Admin Session RBAC | Full owner JSON data export and policy-compliant Personal Intelligence purge. |
| `GET/POST /api/v1/mcp` | `Authorization: Bearer mcp_live_<token>` | Remote MCP JSON-RPC 2.0 server (`initialize`, `tools/list`, `resources/list`, `tools/call` across 14 permission-scoped tools). |

---

## 6. Rollback Procedure (Safe & Non-Destructive)

1. **Application Rollback**: Revert to checkpoint commit `3526a92` (or `main` base `8facb05`) via `git revert <commit-sha>` on a deployment branch after operator review.
2. **Credential & Execution Halt (Zero-Deploy Instant Mitigation)**:
   - Engage **Emergency Stop** in `/admin/alamin-ai` (`POST /api/v1/admin/alamin-ai` `{ "action": "emergency_stop", "halted": true }`) to immediately block all agent turns and MCP write calls.
   - Revoke any active `McpClientCredential` in `/admin/alamin-ai` (`MCP & Multi-Device` tab).
3. **Database Safety**: Migration `20261209000000_personal_intelligence_os` is strictly additive (`CREATE TABLE` / `CREATE INDEX` only; zero `DROP`, `TRUNCATE`, or destructive `ALTER` statements on existing ALAMINN tables), so older application builds remain schema-compatible without data loss.
