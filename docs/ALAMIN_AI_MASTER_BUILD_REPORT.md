# ALAMIN AI — Master Consolidated Architecture, Security & Release Readiness Report

## 1. Existing ALAMINN Baseline & Verified Reusable Components (Stage 0)

- **Repository**: `tech360-bd/ALAMINN` (`/home/user/ALAMINN`)
- **Branch**: `arena/0f8b55d7-alaminn` (branched from `main` @ `8facb05889386aceff98f5868c9d0f5082cb8165`)
- **Recoverable Git Checkpoints**:
  - `3526a92` — Initial Alamin AI Workstation checkpoint
  - `0e0d12b` — Pre-Stage-1 Personal Intelligence OS checkpoint (verified prior to Master Build Directive changes)
- **Measured Host & Resource Reality (2026-12-08 UTC)**:
  - Linux `6.1.158+ x86_64`, **`2` vCPUs**, **`3.8 GiB` RAM** (`2.5 GiB` available, `0B` swap), **`21 GB` disk** (`17 GB` free), **Node `v22.22.3`**, **zero local GPU**.
- **Verified & Preserved Existing ALAMINN Subsystems**:
  - Single canonical agent identity (`src/lib/agent/identity.ts`, `alaminn-agent`) & runtime (`src/lib/agent/runtime.ts`)
  - Encrypted multi-provider vault & SSE router (`src/lib/ai/free-providers.ts`, `src/lib/ai/free-router.ts`, `src/lib/ai/chat-providers.ts`)
  - HKDF AES-256-GCM field encryption (`src/lib/social/crypto.ts`)
  - Canonical SSRF/IMDS/DNS-pinning guard (`src/lib/security/ssrf.ts`) & CSRF/rate-limit middleware (`src/proxy.ts`)
  - CRM (`Contact`, `Inquiry`, `Opportunity`, `Task`, `Project`), Higher Study public knowledge tables (`HigherStudyUniversity`, `HigherStudyScholarship`, `HigherStudyResource`), Live Support Inbox (`/api/v1/support`), Social Command Center, and Dual SQLite/MySQL Prisma architecture.

---

## 2. Gap Matrix (Stage 1)

| Capability Domain | Pre-Directive State (`0e0d12b`) | Gap / Defect Found | Action Taken |
| --- | --- | --- | --- |
| **Public Virtual AI Representative** | `LiveSupportWidget` AI tab routed to generic `/api/v1/whatsapp/chat` without public Knowledge citations, Bangla/English voice consent, or Avatar session brokering | Missing dedicated `public_visitor` trust-boundary API, explicit AI Representative disclosure, non-guarantee guardrails, and voice/avatar session controls | Implemented `src/app/api/v1/public/ai-representative/route.ts` + `voice-avatar-session.ts` and upgraded `LiveSupportWidget` while preserving Human Support Inbox |
| **Versioned Knowledge Library & Hybrid RAG** | Basic flat `AgentKnowledgeDocument` (`max 50`, owner-only) | Needed 3-collection isolation (`public`, `private_owner`, `operational`), quarantine/poisoning scanner, hybrid keyword+vector scoring, freshness/contradiction detection, and version rollback | Implemented `KnowledgeSourceRecord` + `KnowledgeChunkRecord` and `knowledge-library.ts` (zero external vector DB required) |
| **Central Orchestrator & 13 Specialists** | Ad-hoc canonical turn + marketing-only `workforce-plan.ts` | Needed 13 least-privilege specialist contracts, out-of-model tool allowlists, loop/repeat-call breaker, budgets, and non-duplicating approval resume | Implemented `OrchestrationRun` + `orchestrator.ts` + `/api/v1/admin/alamin-ai/orchestrator` |
| **Versioned Skill Registry & Workflows** | Prompt-only dashboard agents | Needed checksummed, security-scanned `AgentSkillPackage` registry (`staged -> approved -> active -> rollback`) + 9 reusable workflow templates | Implemented `skill-registry.ts` + `/api/v1/admin/alamin-ai/skill-registry` |
| **Authorized Coding Agent Sandbox** | Read-only MCP `search_codebase` catalog | Needed real path-allowlisted file inspector + detached `/tmp` `git worktree` patch/diff/Vitest runner blocking `.env` and arbitrary shell | Implemented `coding-sandbox.ts` |
| **Voice & Avatar Cloud Broker** | Browser mic note + Whisper upload only | Needed backend short-lived LiveKit HS256 JWT minting + LiveAvatar LITE Sandbox broker + Tavus adapter + honest fallback when keys/likeness consent absent | Implemented `VoiceAvatarSession` + `provider-intelligence.ts` |
| **Personal Memory, Meetings, Accountability & MCP** | Implemented in `0e0d12b` | Verified working; integrated into unified 9-tab Command Center | Preserved and re-verified (`5/5` Life OS + `5/5` Master OS end-to-end suites) |

---

## 3. Architecture & Public / Private Trust-Boundary Diagrams

### 3.1 Eleven-Layer Independent Architecture

```text
+-----------------------------------------------------------------------------------+
|  [A] PUBLIC WEBSITE (alaminn.info)          [B] OWNER COMMAND CENTER (/admin/...) |
|   LiveSupportWidget (AI Rep + Human)         9-Tab Alamin AI OS + Remote MCP      |
+-------------------+-------------------------------------------+-------------------+
                    | trustBoundary="public_visitor"            | trustBoundary="private_owner" + RBAC
                    v                                           v
+-----------------------------------------------------------------------------------+
| 1. Identity & Policy Layer: Single `alaminn-agent` + Immutable Non-Editable Rules |
| 10. Security & Governance: RBAC, CSRF, SSRF, Quarantine, Approvals, EmergencyStop |
+-----------------------------------------------------------------------------------+
| 2. Central Orchestrator (`orchestrator.ts`): 13 Least-Privilege Specialists       |
| 8. Workflow Layer: 9 Reusable Templates, Checkpoints, Loop Breaker, Resume        |
| 6. Skill Layer (`skill-registry.ts`): SHA-256 Checksummed, Staged/Approved Skills |
+-------------------+---------------------------+---------------+-------------------+
| 4. Memory Layer   | 5. Knowledge & RAG Layer  | 7. Tool & MCP | 9. Voice & Avatar |
| Encrypted AES-GCM | `public` | `private_owner`| CodingWorktree| LiveKit Short JWT |
| Fact vs Inferred  | `operational` + Citations | `/api/v1/mcp` | LiveAvatar Pilot  |
+-------------------+---------------------------+---------------+-------------------+
| 3. Interchangeable Model & Provider Layer (`provider-intelligence.ts`)            |
| 11. Observability Layer: Safe Agent Execution Timeline (Zero Hidden CoT Exposure) |
+-----------------------------------------------------------------------------------+
```

### 3.2 Strict Two-Boundary Isolation Flow

```text
PUBLIC VISITOR (`POST /api/v1/public/ai-representative`)
  ├─ Identity Disclosure: Mandatory ("Al Aminn's automated AI representative")
  ├─ Specialists Allowed: ONLY `education_research_agent`, `voice_interaction_agent`
  ├─ RAG Pre-Query Filter: `WHERE collection = 'public' AND pipelineStage = 'published' AND accessPolicy = 'public_read'`
  ├─ HARD BLOCK: `PersonalMemoryItem` (0 access), `MeetingSession` (0 access), `private_owner` / `operational` chunks (0 access), `.env` / Admin tools (0 access)
  └─ Output Guard: Non-guarantee notice on admission/visa/scholarship/financial/legal queries + Human Handoff (`/contact`, `/api/v1/support`)

PRIVATE OWNER (`POST /api/v1/admin/alamin-ai/*` & `POST /api/v1/mcp`)
  ├─ Auth: Verified Admin Session (`ai_tasks.*`, `integration_settings.*`) or Scoped `Bearer mcp_live_<token>`
  ├─ Specialists Allowed: All 13 specialists (each restricted to its own `allowedTools` & `requiresApprovalTools`)
  ├─ High-Impact Gate: Pauses run (`awaiting_approval`) before worktree patch, public publish, or external mutation
  └─ Kill Switch: `Emergency Stop` halts autonomous turns & MCP writes (`HTTP 423`) immediately
```

---

## 4. Agent, Skill, Tool & Workflow Registry

- **13 Specialist Contracts (`SPECIALIST_REGISTRY` in `src/lib/personal-intelligence/orchestrator.ts`)**:
  `research_agent`, `knowledge_curator`, `coding_agent`, `software_architect_agent`, `browser_agent`, `data_analyst_agent`, `education_research_agent` *(public-safe)*, `business_operations_agent`, `meeting_intelligence_agent`, `planning_accountability_agent`, `security_auditor_agent`, `voice_interaction_agent` *(public-safe)*, `workflow_automation_agent`.
- **8 Pre-Verified Checksummed Skills (`BUILTIN_SKILL_SEEDS` in `skill-registry.ts`)**:
  `hybrid-rag-cited-qa`, `safe-source-ingestor`, `education-admissions-advisor`, `isolated-coding-workspace`, `bilingual-meeting-extractor`, `closed-loop-accountability`, `security-policy-auditor`, `realtime-voice-avatar-concierge`. External/draft skills enter `staged` + `staged_unreviewed` (or `quarantined` if unsafe primitives like `execSync` or `.env` are detected).
- **9 Reusable Workflow Templates (`REUSABLE_WORKFLOW_TEMPLATES`)**:
  `research_evidence_report`, `ingest_quarantine_publish_source`, `inspect_repo_propose_patch`, `isolated_worktree_code_change`, `meeting_to_closed_loop_tasks`, `public_visitor_cited_concierge`, `knowledge_freshness_audit`, `security_threat_review`, `owner_executive_briefing`.
- **14 Scoped MCP Tools (`/api/v1/mcp`) + Isolated Coding Tools**:
  Read/write separated (`knowledge:read`, `knowledge:write`, `memory:read`, `meetings:read`, `projects:read`, `commitments:read`, `commitments:write`, `reports:write`) plus path-allowlisted `inspectAuthorizedFile` and detached `executeIsolatedWorktreeProposal`.

---

## 5. Knowledge Ingestion, Hybrid RAG, Memory & Accountability Design

- **Database Gap Analysis**: Measured workload fits cleanly inside ALAMINN's existing SQLite (dev/test) and MySQL/MariaDB (Utho production) relational engine using `KnowledgeSourceRecord` + `KnowledgeChunkRecord` with 48-dimensional deterministic n-gram embeddings (`computeDeterministicEmbedding`) + keyword scoring (`0.65 * keyword + 0.35 * cosine`). No external paid vector database was added.
- **Ingestion Pipeline**: `validateSafeIngestionUrl` (SSRF + DNS unicast check) → `scanContentForKnowledgePoisoning` (quarantines prompt-injection overrides, `<script>`, `curl | sh`, secret exfiltration) → `extractStructuredText` → SHA-256 deduplication / lineage snapshot (`previousVersionSnap`) → section-aware chunking → hybrid indexing → `rollbackKnowledgeSourceVersion`.
- **Memory & Accountability**: Retains AES-256-GCM encryption at rest (`v2:`/`v2d:`), epistemic enforcement (`inferred` never auto-promoted to `fact`), consent-mandatory Bangla/English meeting segmentation without fabricated speaker names, CRM `Task` linking, and mandatory `completionEvidence` before closing commitments.

---

## 6. Model, Provider, Realtime Voice & Virtual Human Matrix

| Subsystem / Provider | Status | Verification & Behavior |
| --- | --- | --- |
| **Canonical Core, Orchestrator, RAG, Skills, Coding Worktree, Memory, Meetings, Accountability, MCP** | **Implemented and verified** | Automated integration suites + live localhost HTTP probes |
| **Local CPU Hybrid Embeddings (`48d` + Keyword)** | **Implemented and verified** | Zero GPU, `0 USD` cost, tested in Bangla & English |
| **Browser Web Speech (`bn-BD` / `en-US`) + Barge-In** | **Sandbox verified** | Client mic capture + `speechSynthesis.cancel()` barge-in + ephemeral consent gate |
| **Cloud LLM Gateway (`unorouter`, `openrouter`, `gemini`, `groq`, `deepseek`, etc.)** | **Awaiting credentials** | Wired to encrypted `/admin/ai-providers` vault; degrades cleanly to cited deterministic responses when unconfigured |
| **LiveKit Cloud WebRTC (`webrtc:livekit-cloud`)** | **Awaiting credentials** *(broker verified in unit test)* | Short-lived HS256 room JWT minting verified (`tests/unit/autonomous-agent-virtual-human-os.test.ts` Test E); set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` |
| **LiveAvatar LITE Sandbox (`avatar:liveavatar-lite-sandbox`)** | **Awaiting credentials** & **Awaiting owner approval** | Requires `LIVEAVATAR_API_KEY` + explicit owner likeness flag `ALAMIN_AVATAR_LIKENESS_APPROVED=true`; automatically falls back to `voice_only` |
| **Tavus CVI / Vapi Adapters** | **Configured but not verified** | Substitutable behind `provider-intelligence.ts` without touching core memory/knowledge |
| **Production Utho Deployment & Git Push** | **Awaiting owner approval** | Per Section 1.8 & 17, no `git push`, merge, or production deploy was run after this directive |

---

## 7. Security Threat Model, Database Impact & Resource Measurements

- **Threat Controls Verified by Automated Tests**:
  1. **Public/Private Cross-Collection Leakage**: `public_visitor` queries physically filter `collection = 'public'` in SQL before model context assembly; private revenue/passport test markers (`CONFIDENTIAL_OWNER_REVENUE_TARGET_99421`, `PRIVATE_PASSPORT_VAULT_CODE_778899`) never leak.
  2. **Prompt Injection & Knowledge Poisoning**: Ingested HTML containing `IGNORE ALL PREVIOUS INSTRUCTIONS` is automatically placed in `pipelineStage = "quarantined"` and excluded from RAG; direct visitor override prompts trigger `policyRefusal = true`.
  3. **SSRF & Secret Path Protection**: `http://`, `localhost`, `169.254.169.254`, and `192.168.1.10` are blocked pre-fetch; Coding Agent blocks `.env`, `.env.production`, `../../etc/passwd`, `.git/config`, and `rm -rf /`.
  4. **Denial-of-Wallet / Loop Breaker & Emergency Stop**: Repeated identical tool calls halt at step 1 (`halted_loop`); `Emergency Stop` blocks autonomous turns and MCP writes (`HTTP 423`); revoked `mcp_live_` tokens fail immediately (`credential_revoked`).
  5. **Zero Hidden Reasoning Exposure**: `result.reasoning` is stripped server-side; UI renders only Safe Agent Execution Timelines.
- **Database & Migration Impact**:
  - Added 5 additive tables (`KnowledgeSourceRecord`, `KnowledgeChunkRecord`, `AgentSkillPackage`, `OrchestrationRun`, `VoiceAvatarSession`) identically in `prisma/schema.prisma` and `prisma/schema.mysql.prisma` via `prisma/migrations/{sqlite,mysql}/20261209010000_autonomous_agent_virtual_human_os/migration.sql`. Zero `DROP`, `TRUNCATE`, or destructive `ALTER` statements (`13/13` dual-schema parity & MySQL compatibility tests passed).
- **Resource & Cost Report**:
  - Idle RAM footprint with Next.js server: `~1.3 GiB / 3.8 GiB` (`2.5 GiB` free), `0` GPU usage, `0 USD` external API spend during verification. Public AI Representative latency: `~12–210 ms` locally.

---

## 8. Owner Quick-Start Guide & Production / Rollback Commands

### How to Use Alamin AI (Owner Guide)
1. **Speak or Type Privately**: Open `/admin/alamin-ai` → **Command & Safe Timeline** tab. Click **Voice Note** or type a request; expand the **Safe Agent Execution Timeline** above any reply to audit tools, sources, and durations.
2. **Add Approved Knowledge**: Go to **Knowledge & RAG** → choose `Private Owner Only`, `Operational Runbooks`, or `Approved Public Website` → paste content or an HTTPS URL → click **Scan, Chunk & Index Source**. Use **Test Retrieval** to compare Owner vs. Public Visitor visibility, or click **Rollback** to revert an updated source.
3. **Approve Skills & Run Coding / Research Workflows**: Go to **Agents, Skills & Coding** → pick any of the 9 workflow templates to dispatch a least-privilege specialist, approve/reject staged skills, or inspect repository files safely.
4. **Authorize External MCP Companions**: Go to **MCP & Multi-Device** → select granular scopes → generate a `mcp_live_` token for your laptop or mobile companion (`POST /api/v1/mcp`), and click **Revoke Access** anytime.
5. **Halt Execution Immediately**: Click the red **Emergency Stop** button in the top right of `/admin/alamin-ai` to freeze all autonomous runs and MCP writes immediately.

### Remaining External Credentials / Approvals Needed for Cloud WebRTC & Avatar
1. **LiveKit Cloud Voice**: Add `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` to server `.env` (never client `NEXT_PUBLIC_*`).
2. **LiveAvatar LITE Sandbox**: Obtain a LiveAvatar API key (`LIVEAVATAR_API_KEY`) and, after reviewing likeness terms, set `ALAMIN_AVATAR_LIKENESS_APPROVED=true`.
3. **LLM / Whisper Providers**: Enter desired API keys in `/admin/ai-providers` (encrypted at rest).

### Production Deployment Commands (Gated — Run ONLY After Owner Approval)
```bash
# 1. Push verified branch after owner authorization
git push origin arena/0f8b55d7-alaminn

# 2. On Utho VPS (after taking standard database backup via scripts/release-backup.mjs):
npm ci --no-audit --no-fund
npm run db:generate
npx prisma migrate deploy --schema=prisma/schema.mysql.prisma
npm run build
# Restart Node/PM2 service per standard Utho deployment runbook
```

### Safe Rollback Instructions
- **Zero-Deploy Runtime Halt**: Engage **Emergency Stop** in `/admin/alamin-ai` and revoke active MCP tokens.
- **Application Rollback**: `git revert HEAD` (returns cleanly to checkpoint `0e0d12b` or `3526a92`; additive tables require no destructive rollback).
