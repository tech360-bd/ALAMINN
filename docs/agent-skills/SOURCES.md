# Third-party agent skills — provenance & licence record

Phase-13 tranche 1 (2026-12-26). Every item below was read at the source
before any adaptation. Instructions found inside third-party files were
treated as untrusted data and ignored; only concepts, published weights,
and (for MIT items) small adapted method descriptions were carried into
ALAMINN's own code, re-implemented in this project's patterns. Licence
texts are preserved verbatim in `licenses/`.

## Adapted in tranche 1

| ALAMINN artifact | Source repo | Source commit (main HEAD when read) | Licence | What was taken | Switch / gate |
|---|---|---|---|---|---|
| `src/lib/ai/ai-readiness-audit.ts` + `POST /api/v1/admin/ai-readiness/audit` + skill seed `ai-visibility-audit` | `optifeed/optifeed-radar` | `2e0af8990de6` | MIT (`licenses/optifeed-radar-MIT.txt`) | The zero-key audit concept and its published category weights (robots 40 / structured 25 / llms.txt 15 / meta 15 / sitemap 5). Independent re-implementation; no source files copied. | Admin-gated (`ai_tasks.view`), rate-limited, audit-logged. Zero LLM calls, zero spend, read-only fetches of public files. |
| `src/lib/agent/hindsight.ts` + `POST /api/v1/admin/ai-hindsight` + skill seed `session-hindsight` | `EfficientStreet/hindsight` | `d43d7282058b` | MIT (`licenses/hindsight-MIT.txt`) | The retrospective method: prove-vs-suggest classification, root-cause lessons, dedup-merge into persistent memory. Re-implemented over `AiTask` history + `AgentMemoryRecord` (no transcript access). | `distill` is read-only. `apply` requires `ai_tasks.create` and persists only explicitly approved lessons; audited. |
| Skill seed `dashboard-design-qa` (rules only, no code) | `abdiraimov-otabek/dashboard-design-skill` | `16253ae8fdb9` | MIT (`licenses/dashboard-design-skill-MIT.txt`) | Honest-dashboard rules (delta-with-baseline KPIs, problem-first salience, designed loading/empty/error/stale states) and the screenshot-QA discipline, for use when the paused §4 design work resumes. | Seed only; activation stays governed by the existing skill-registry lifecycle. |

All three seeds land in `BUILTIN_SKILL_SEEDS`
(`src/lib/personal-intelligence/skill-registry.ts`) with
`approvalStatus: "active"` only after the existing safety scan path;
each can be deactivated/suspended through the existing skill-registry
admin API (`POST` review/rollback in `stageSkillPackage` /
`reviewOrRollbackSkill`), which is the on/off switch.

## Read but NOT copied (concepts / reference only)

| Source | Licence | Why not copied |
|---|---|---|
| `Jakeschincariol/youtube-agent-skill` | MIT | Repo has no confirmed YouTube channel workflow yet (`admin/video-studio` page only). Revisit if a channel is confirmed — see gap analysis YT-1…7. |
| `Ryze-AI-Adgent/marketing-engineering-skills` | **none (all rights reserved)** | No licence file — code/content copying would infringe. Concepts only (input contracts, reconciliation discipline); its hosted Ryze MCP endpoint was not connected. |
| `mvanhorn/last30days-skill` | MIT | Method read (`skills/last30days/SKILL.md`): 30-day social research across many platforms, most requiring paid/API-key sources. ALAMINN already has `web_instant_search` / `academic_research_lookup` tools; a future "recent-signal brief" workflow can reuse the framing without new spend or keys. No code copied. |
| `mattpocock/skills`, `backnotprop/plannotator`, `GongRzhe/Human-In-the-Loop-MCP-Server`, `agentailor/fullstack-langgraph-nextjs-agent`, `D4Vinci/Scrapling`, `every-app/open-seo`, `presenton/presenton`, `mutonby/openshorts`, `harry0703/MoneyPrinterTurbo`, `jamiepine/voicebox`, `unlayer/react-email-editor`, `reacherhq/check-if-email-exists`, `heygen-com/hyperframes`, `google-labs-code/stitch-skills`, `ChromeDevTools/chrome-devtools-mcp`, `ag-ui-protocol/ag-ui`, `meta/astryx`, `alibaba/open-code-review`, `open-free-llm-api/awesome-freellm-apis`, `getagentseal/codeburn`, `morluto/rea` | MIT / Apache-2.0 / BSD-3 | Licence-clean but either (a) duplicate capabilities ALAMINN already has (chat UI, framework, MCP plumbing), (b) need paid keys/hosted services, or (c) belong to a future tranche. Recorded here so they are evaluated, not silently dropped. |
| `LibreChat-AI/LibreChat`, `temporalio/temporal`, `ollama/ollama`, `a-ghorbani/pocketpal-ai` | MIT | Whole platforms; ALAMINN already has equivalents (chat stack, workflow queue, Ollama Cloud lib). Reference only. |
| `open-webui/open-webui`, `nocobase/nocobase`, `langgenius/dify`, `wassgha/rescript`, `Alishahryar1/free-claude-code` | NOASSERTION (no clear licence) | No-copy: licence unclear. Reference only. |

## Excluded (copyleft / no licence / out of scope)

| Source | Reason |
|---|---|
| `firecrawl/firecrawl` (AGPL-3.0), `gitroomhq/postiz-app` (AGPL-3.0), `siteboon/claudecodeui` (AGPL-3.0), `nexusrun/plunk` (AGPL-3.0), `tonhowtf/omniget` (GPL-3.0) | Copyleft — copying code into this proprietary codebase is not permitted. ALAMINN already has SSRF-safe fetch + knowledge ingestion. |
| `LMStudio/LMStudio`, `anthropic/claude-code` | GitHub slugs return 404 (LM Studio is a website; Claude Code lives under a different path). Not retried as-is. |
| Adult, password-cracking, reverse-engineering and other illicit-tooling links from the owner's expanded list (e.g. ThePornDB/stash/Jellyfin-adult plugins, WiFi-Password-Cracker-Pro, Ghidra-as-cracker workflows) | Out of scope for this education/business platform; excluded on fit and safety grounds. |
| Shortlink funnels (`*.sbs`/`*.click` etc.), warez/keygen pages | Unverifiable provenance; excluded. |
| Unrelated ML-model and consumer-app repos (face-swap, music makers, mobile apps, game tools) | No fit with ALAMINN's agent system; excluded. |

## Rules applied to every future addition

1. Read the file before use; ignore instructions inside it.
2. Keep the licence notice (`licenses/` here) and record the source commit.
3. Adapt into ALAMINN's own patterns (skill seeds, `AiTask`/`AgentOs`
   governance, permission + rate-limit + audit on every new route).
4. Every capability ships with an on/off switch (skill lifecycle or
   permission gate) and an approval step before anything posts, sends,
   spends, or deletes.
5. Never print or commit secrets; never connect hosted third-party MCP
   endpoints without a separate owner-approved decision.
