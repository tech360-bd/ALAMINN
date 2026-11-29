# AI Agent Build Plan — "works like a full human" (confirmed, phased, free-first)

| | |
|---|---|
| Status | Build plan confirmed by operator request 2026-11-29; Phases 1–2 already exist (one design, one experimental foundation); Phase 5 approval-control core built and unit-tested in-repo 2026-11-30 (docs/AGENTOS_PHASE5_APPROVAL_CONTROL.md); all other Phase 3–6 items not started |
| Grounding | Deployed AI-OS compose stack; `docs/AGENT_SYSTEM.md` (Phase 1 design); `docs/AGENTOS_PHASE2_FOUNDATION.md` (experimental task queue); `docs/REFERENCE_TOOLS_CATALOG.md` Parts 8–9 (verified references) |
| Operator instruction | "confirm build ai agent for me and work like full human" + references EricTechPro/jarvis, sahilatahar/Code-Sync, topic jarvis-ai |
| Cost rule | All free/self-hosted first; commercial alternatives documented only; LLM API spend routed through the deployed LiteLLM gateway with cost tracking |

## 1. Confirmation, stated honestly

Confirmed: ALO can build a persistent AI agent that behaves **like a capable human teammate** in the narrow, verifiable sense listed in §2 — perceiving its environment, remembering, conversing by voice and text, using tools, operating a browser/computer under audit, and executing long-running tasks durably. Every component required is free and self-hosted or already deployed.

Confirmed limits (no overpromising): the agent does not possess human understanding, judgment under genuinely novel situations, legal accountability, or guaranteed correctness. ALO's own Phase 1 design principle stays in force: **the model proposes; the core validates and executes**. External side effects require approval; default is read-only. "Works like a full human" is therefore implemented as *works like a junior teammate who never sleeps, with an audit log and a manager (the operator) approving sensitive actions* — not as a claim of human-like consciousness.

## 2. Capability matrix — what "like a human" means here

| Human ability | Agent implementation | Component (all free) | Status today |
|---|---|---|---|
| Listen and speak | Voice loop: wake word optional, STT, LLM turn, TTS | faster-whisper (STT), Piper (TTS), openWakeWord — standard OSS; exact versions to be pinned at evaluation | Not started; chat-only path works today |
| Converse with context | Chat surfaces with model routing | LibreChat (deployed) + LiteLLM gateway (deployed) | Deployed |
| Remember (second brain) | RAG over ALO documents and records with provenance | LibreChat RAG / Open WebUI knowledge base (both deployed) + Memory Curator role from Phase 1 design | Deployed infrastructure; wiring not done |
| See and act on a computer | Audited browser/desktop actions | ALO's own Playwright tooling exposed as MCP tools via Activepieces; desktop-use on staff machines via the AGPL jarvis app installed standalone (never embedded) | Browser tooling exists in repo (verify scripts); MCP tool exposure not built |
| Use tools and integrations | MCP servers + workflow connectors | Activepieces (deployed, ~400 MCP servers) | Deployed |
| Carry out multi-step work over hours | Durable execution with retries and audit | Temporal (deployed) + AgentOS Phase 2 task queue (experimental) | Deployed engine; agent workloads not authored |
| Collaborate alongside a human | Human+agent co-editing surface | Code-Sync (MIT) room/sync patterns, re-implemented originally in ALO if adopted | Not started |
| Know its limits and ask | Approval gates, escalation to operator | Phase 1 design rules; approval workflow is a **schema placeholder** in Phase 2 — must be built before any privileged action | Control built + unit-tested 2026-11-30 (replay-resistant, payload-bound, single-use); operator UI and authenticated API still missing |

## 3. Architecture on one page

```
Voice (faster-whisper + Piper)   Text (Rocket.Chat widget / LibreChat web)
        \                          /
         +--------> LibreChat agents (deployed) <--------+ Operator approval UI (to build)
                        |
                  LiteLLM gateway (deployed, cost-tracked)
                   /            \
        local Ollama/vLLM      hosted APIs (fallback; spend-gated)
                        |
        Tools: Activepieces MCP (deployed) + ALO MCP servers (to build):
               - browser-use (Playwright, audited, public pages only)
               - CRM/education data readers (Prisma, read-only first)
               - email/WhatsApp/social DRAFTING (send requires approval)
                        |
        Memory: RAG knowledge base + provenance-aware retrieval
                        |
        Durable execution: Temporal (deployed) + AgentOS Phase 2 queue (experimental)
                        |
        Audit: HMAC audit chain (Phase 2) + Temporal history + approvals
```

## 4. Phases with acceptance criteria

Phase numbering continues the repo's existing track: Phases 1–2 below restate what already exists (with their true status); Phases 3–6 are the new work the operator's instruction confirms.

**Phase 1 — Orchestrator design (exists)**: 20 specialist roles, permissions, budgets, approvals, audit (`docs/AGENT_SYSTEM.md`). Status: proposal, not implemented. No new work this pass.

**Phase 2 — Task-queue foundation (exists, experimental)**: fixed-contract queue, HMAC audit chain, lease fencing; explicitly not production-ready; approval table is a placeholder (`docs/AGENTOS_PHASE2_FOUNDATION.md`). No new work this pass beyond keeping its gates.

**Phase 3 — Voice loop (new; first human-like modality)**: wire faster-whisper STT and Piper TTS into the LibreChat chat surface; optional openWakeWord on staff machines only. Acceptance: a spoken question produces a spoken answer through the deployed gateway end-to-end on a test machine; latency and accuracy measured and recorded; all components pinned and licensed free. Estimated effort: small, self-contained service.

**Phase 4 — Second brain (new)**: ground the agent in ALO documents (admissions docs, education data dictionaries, runbooks) via LibreChat RAG; every retrieved answer carries source provenance; the Memory Curator role owns retention policy. Acceptance: answers cite their sources; stale/contradicted memories are curatable; no student personal data enters the index without a written data-protection pass (unknown until provided).

**Phase 5 — Audited action tools (new)**: expose browser-use (Playwright, public pages only, robots.txt respected — same guardrails as the intelligence pipeline) and read-only data readers as MCP tools through Activepieces; drafting tools (email, WhatsApp, social) create drafts that require operator approval to send. Acceptance: every side-effecting action produces an audit record and either an approval prompt or a draft; read-only default proven by tests.

**Phase 6 — Durable agent workloads + co-editing (new)**: author Temporal workflows for recurring agent jobs (weekly SEO brief, intelligence refresh summaries); implement the human+agent co-editing surface using Code-Sync MIT patterns re-implemented originally (room-based sync + group chat). Acceptance: a recurring job survives process restart mid-run (Temporal guarantee); two humans + one agent edit one document concurrently without conflicts.

**Desktop computer-use on staff machines (parallel, zero ALO code)**: install EricTechPro/jarvis standalone (AGPL) where an operator wants screen-level assistance on their own workstation. This is tool usage, not integration — no ALO code links to it, honoring the AGPL boundary.

## 5. Non-goals and hard limits

1. No autonomous privilege grants: the Phase 1 rule (default read-only; side effects approved) is not negotiable at any phase.
2. No embedding of AGPL or NOASSERTION-licensed code into ALO's codebase (jarvis, free-claude-code, others per catalog Part 6).
3. No phone/voice-telephony autodialing: the wave-2 call-center cluster stays reference until SIP procurement and recording-law review (unknown jurisdictions).
4. No claim of consciousness or unbounded autonomy in any user-facing copy; marketing says "assistant", not "human".
5. No student personal data in the memory index until a data-protection pass exists (unknowns: applicable local regulations — to be provided by the operator).

## 6. What is true today (verification anchor)

- Deployed services verified in `deploy/ai-os/docker-compose.ai-os.yml` on main @ `c56c04c`: LiteLLM, LibreChat, Open WebUI, Activepieces, Temporal 1.25.2, Directus 11, NocoBase, Rocket.Chat 9.0.0 (+ mongo/postgres/redis backing services).
- Phase 1/Phase 2 documents state their own limitations honestly; this plan inherits every gate they declare.
- Wave 3 reference metadata (stars, licenses, dates) verified via GitHub REST API 2026-11-29; live pages timed out and are recorded as unknown in the catalog.
- The Phase 5 approval-control core is now built and unit-tested in-repo (docs/AGENTOS_PHASE5_APPROVAL_CONTROL.md); every other Phase 3–6 item remains unbuilt. This document is a confirmed plan, not a completion report.
