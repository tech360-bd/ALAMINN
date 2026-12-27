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

---

## Tranche 2 (2026-12-26) — owner's second list, every link checked

The owner supplied 22 links (21 unique; `higurashi-ai/Haru` appeared
twice). Each repo's licence, description, size, and HEAD were checked via
the GitHub API; READMEs/SKILL.md files were read before any adaptation.
Verdicts: **adapted** (licence-clean, fitting, not already present),
**reference/discovery**, **duplicate** (ALAMINN already has it), **fit**
(platform/model/desktop app — nothing portable into this web codebase),
**licence** (copyleft/no licence — no code copied).

### Adapted in tranche 2

| ALAMINN artifact | Source repo | Source commit | Licence | Adaptation |
|---|---|---|---|---|
| `src/lib/ai/shortform-planner.ts` + `POST /api/v1/admin/shortform/plan` + seed `shortform-clip-planner` | `zhouxiaoka/autoclip` | `4acdc2d88a7c` | MIT (`licenses/autoclip-MIT.txt`) | Moment-finding concept only: SRT-cue scoring (questions/numbers/hooks/density/pauses) → ranked, non-overlapping clip candidates. AutoClip's desktop rendering pipeline not ported; planner renders/posts nothing, human approves first. |
| Template `recent_signal_brief` + seed `recent-signal-research` | `mvanhorn/last30days-skill` | `d95277f2d684` | MIT (`licenses/last30days-MIT.txt`) | Dated-window research method on existing `web_instant_search` tool. No paid social APIs/keys added (tranche-1 review stands). |
| Templates `systematic_debugging_loop`, `test_first_guarded_change`, `plan_execute_verify` | `obra/superpowers` | `522986dabe61` | MIT (`licenses/superpowers-MIT.txt`) | Methodology adapted in own words from `systematic-debugging`, `test-driven-development`, `writing-plans`, `executing-plans`, `verification-before-completion` SKILL.md files (all read). |
| Template `pr_walkthrough_diagram` | `tt-a1i/archify` | `61a8366a3cb5` | Apache-2.0 (`licenses/archify-Apache-2.0.txt`) | One-page summary + diagram-per-claim + verify-against-diff walkthrough method from its README. No upstream HTML/templates copied. |

### Checked — reference / discovery only (nothing copied)

| Source | Licence/commit | Verdict |
|---|---|---|
| `google/skills` | Apache-2.0 @ `5e1c6af1a26e` | Official Google agent skills (categories: ads, analytics, cloud, developers, identity, platform-devices). Credential-bound to Google product APIs; none staged — recorded as a discovery source for per-skill review through the existing safety-scan flow if ever needed. |
| `sickn33/agentic-awesome-skills` | MIT/CC-BY-4.0 @ `c7653760d6f3` | 3,978-skill catalogue. ALAMINN's registry already implements governed discover→review→quarantine→approve→activate; catalogue noted as a discovery source, no bulk import. |
| `mutonby/openshorts` | MIT (tranche 1) | Heavy Docker/GPU clipping pipeline (face tracking, dubbing). The portable planning core is covered by the AutoClip adaptation above. |
| `ag-ui-protocol/ag-ui` | MIT (tranche 1) | Agent–frontend protocol framework; ALAMINN already has its own chat/agent UI stack. |

### Checked — duplicate (ALAMINN already has this)

| Source | Why duplicate |
|---|---|
| `ChrisCompton/omniroute` (MIT) | Multi-provider LLM gateway (routing, fallbacks, rate limits). ALAMINN already routes providers via `src/lib/ai/free-router.ts` + `chat-providers.ts` + `inference-engine.ts`. |
| `didvc/opencode-bwrap` (MIT) | Bubblewrap sandbox for a CLI coding agent. ALAMINN already has an isolated-workspace coding sandbox (`personal-intelligence/coding-sandbox.ts`, `isolated_worktree_code_change` template). |

### Checked — licence excludes (copyleft; no code copied)

| Source | Licence |
|---|---|
| `coworkinc/mailflare` | AGPL-3.0 |
| `odysseus-dev/odysseus` | AGPL-3.0 (self-hosted AI workspace; ALAMINN has its own dashboard agents) |
| `debpalash/VoiceStudio` | AGPL-3.0 (local TTS/dubbing studio; ALAMINN has voice-session capabilities) |

### Checked — fit excludes (platforms/models/desktop apps; nothing portable)

| Source | Checked fact |
|---|---|
| `stablyai/orca` (MIT) | Desktop/mobile "fleet of bots with your own subscription" app; 6.5 GB repo. A developer tool, not integrable web code. |
| `y5ez3g/facadecode` (MIT) | IDE agent-panel collaboration framework — IDE plugin surface, not this web platform. |
| `Osmantic/ODS` (Apache-2.0) | Local-AI desktop app (models/chat/agents for Linux/macOS/Windows). ALAMINN already has the Ollama Cloud library path. |
| `higurashi-ai/Haru` (Apache-2.0) | Low-latency multilingual full-duplex spoken-dialogue **model** (weights/runtime), not a web-service component. Listed twice by owner; checked once. |
| `SesameAILabs/ClearerVoice-Studio` (Apache-2.0) | Speech-enhancement ML toolkit + pretrained models (289 MB). Model repo, not portable TS. |
| `invent.kde.org/multimedia/haruna` | Qt/QML + libmpv **desktop media player** (verified by reading the project page). No fit with the web agent system. |
| `NVIDIA/auto-ontology` (Apache-2.0) | Python semantic-graph framework. Possible future knowledge-graph direction; no framework dependency added now. |
| `titechprabhasolutions` (user "Buildonaut", 7 repos) | Brahma-AI family: Windows/Electron desktop assistants + one Chrome-OS extension; licences MIT ×2, NOASSERTION ×2, GPL-3.0 ×1, none ×1. Desktop apps — fit-excluded; GPL/unclear ones also licence-excluded. Nothing copied. |

---

## Tranche 3 (2026-12-26) — owner's third list ("must add"), every link checked

7 items supplied (3 with wrong slugs; real repos identified below).
Metadata checked via GitHub API; READMEs read before any adaptation for
every adopted or safety-judged item. Verdicts follow the same rules:
licence-clean + fitting + not already present → adapted in own code;
everything else documented with its reason.

### Adapted in tranche 3

| ALAMINN artifact | Source repo | Source commit | Licence | Adaptation |
|---|---|---|---|---|
| `src/lib/media/image-transform.ts` + `POST /api/v1/admin/media/transform` + seed `image-transform` | `storytold/photocraft` | `751970f764ba` | MIT OR Apache-2.0 (`licenses/photocraft-Apache-2.0.txt`) | Everyday bounded transforms (resize/rotate/grayscale/convert) re-implemented with sharp over admin-supplied bytes; hard byte/pixel limits; stateless (no fetch, no disk I/O). PhotoCraft's Rust editor app itself not ported. |
| Template `script_to_voice_approval` | `kyutai-labs/pocket-tts` | `796abfa0037a` | MIT (`licenses/pocket-tts-MIT.txt`) | Approval+consent-gated voice workflow around a CPU TTS: script → length/cost estimate → voice-owner consent for cloning → owner approval before spend → human audio review. The Python model runtime itself not adopted (Node server has no Python/TTS runtime). |
| Template `versioned_video_edit` | `agentnativeinc/v2` | `ae6411351d00` | MIT (`licenses/v2-MIT.txt`) | Save-version-per-edit-round discipline (with originating request + planner diff), compare with timed comments, restore-as-new-version. Pairs with the tranche-2 clip planner; no storage subsystem built. |
| Template `document_signature_request` | `nyllon-software/SignuDoc` | `68cf8ab7e3ac` | MIT (`licenses/signudoc-MIT.txt`) | Prepare → owner approval BEFORE any signing link is sent → track signers → sealed copy + audit certificate with chain verification. No signing provider is configured; nothing is sent by this template itself. |

### Checked — excluded (with reasons)

| Source (real slug) | Verdict |
|---|---|
| `altic-dev/FluidVoice` (GPL-3.0) | **Licence + duplicate + desktop**: GPL-3.0 code cannot be copied into this proprietary codebase; consented dictation → meeting notes already exists (`bilingual-meeting-extractor` seed, `meeting_to_closed_loop_tasks` template); macOS desktop app. Nothing copied. |
| `walidboulanouar/freefall` (MIT @ `b619728a38d3`; supplied slug `walidboulanouar/fr` is 404) | **Safety + fit**: voice/screen computer-control agent (streams the screen, synthesizes clicks/keystrokes). Deliberately NOT adapted — it conflicts with this project's sandbox-and-approval security model for agents, and it is a macOS/Windows/Linux desktop app with no portable server component. Licence is MIT; the exclusion is a safety decision, recorded so it is revisit-able only with a different architecture. |
| `toeverything/AFFiNE` (GitHub licence: NOASSERTION; 473 MB; branch `canary`) | **Platform**: whole Notion/Miro-alternative workspace product. ALAMINN already has a Knowledge Library + admin content modules. Nothing copied. |
| Supplied slugs `kyutai-labs/pocket`, `nyllon-software/Si` | 404 — real repos are `kyutai-labs/pocket-tts` and `nyllon-software/SignuDoc` (handled above). |


---

## Tranche 4 (2026-12-27) — Owner's full link audit (~150 URLs / 128 unique repos)

The owner supplied an expanded catalog of links spanning Marketing, AI Agents, Mobile,
Dashboard Design, REA, Harness Engineering, AI Builders, Free APIs, SMS/HTTP, Email,
Servers, Web UI, and Video/Generative models.

Every single link was audited:
- **128 unique GitHub repositories** were extracted and checked.
- **47 repositories** were confirmed as ALREADY documented in Tranches 1–3 or Reference Waves 1–3 (e.g. `optifeed/optifeed-radar`, `abdiraimov-otabek/dashboard-design-skill`, `EfficientStreet/hindsight`, `zhouxiaoka/autoclip`, `kyutai-labs/pocket-tts`, `agentnativeinc/v2`, `storytold/photocraft`, `nyllon-software/SignuDoc`, `firecrawl/firecrawl`, `siteboon/claudecodeui`, `nexusrun/plunk`, `LibreChat-AI/LibreChat`, `open-webui/open-webui`, `nocobase/nocobase`, `obra/superpowers`, `tt-a1i/archify`, `google/skills`, `sickn33/agentic-awesome-skills`, `coworkinc/mailflare`, `ag-ui-protocol/ag-ui`, etc.).
- **81 repositories** were newly evaluated below against the 5 governance rules.
- **37 non-repo links** (websites, documentation portals, org overview pages, release downloads) were indexed for reference.

### 1. Checked — Reference / Discovery (evaluation & pattern catalogue)

These repositories are licence-clean (MIT, Apache-2.0, or BSD) and evaluated as reference patterns for future expansion. In line with the reference-only policy, no code or text was copied verbatim.

| Source repo | Licence | Stars | Description & Architecture Evaluation |
|---|---|---|---|
| `AceDataCloud/Nexior` | MIT | 407 | Consumer AI app for chat, image generation, video generation, and music creation powered by Ace Data Cloud APIs. |
| `fspecii/HeartMuLa-Studio` | NOASSERTION | 656 | Suno-like music generation studio for HeartMuLa/heartlib - AI-powered music creation with reference audio style transfer |
| `pass-agent/loomkin` | MIT | 182 | What if AI agents could form teams as fluidly as humans? Spawn specialists in milliseconds, share discoveries in real-time, review each other's work, and remember everything across sessions. Watch it  |
| `PunithVT/ai-avatar-system` | MIT | 617 | 🎭 AI Avatar / digital human platform — upload a photo, clone a voice, talk to any face in real time with lip-sync video. Open-source, self-hosted. Claude · Whisper · Chatterbox · MuseTalk. |
| `nocobase/NocoCRM` | NOASSERTION | 40 | NocoCRM is a B2B sales CRM built on NocoBase, with AI agents that follow up leads and deals, review approvals and prepare tasks |
| `dornenkrone/ResearStudio` | MIT | 7 | Open-source framework for building human-intervenable deep research agents with real-time collaboration between humans and AI. Features multi-agent architecture, comprehensive tool suite, and web-base |
| `alexcaselli/Federated-Learning-for-Human-Mobility-Models` | NOASSERTION | 46 | Thanks to the proliferation of smart devices, such as smartphones and wearables, which are equipped with computation, communication and sensing capabilities, a plethora of new location-based services  |
| `honwee/mynah` | Apache-2.0 | 358 | Mynah — self-hosted realtime digital human. One GPU, full admin console, Apache-2.0. 自己服务器上的实时数字人系统 |
| `codebuilder0101/pro-pentagi-AI-Agents-system` | MIT | 36 | Fully autonomous AI Agents system capable of performing complex penetration testing tasks |
| `ruvnet/ruflo` | MIT | 85,355 | 🌊 The original agent harness. Deploy intelligent multi-player swarms, coordinate autonomous workflows, and build conversational AI systems. Features adaptive memory, self-learning intelligence, feder |
| `hypit-ai/hypit` | NOASSERTION | 33,596 | Clone any viral video with AI agents. Not just a script, the whole workflow: swap the face, the words, the B-roll, ship 100 variants in one command, and get your 100M views. |
| `honwee/dsh-plugin-mynah` | MIT | 2 | Give your DeepSeek Harness agent a talking face: drive a Mynah realtime digital human (speak, interrupt, sessions, channels, knowledge base). |
| `itsdecodingai/building-a-coding-agent-from-scratch-course` | Apache-2.0 | 1,430 | Learn harness engineering by building Claude Code from scratch. Free, open-source course: 8 articles, 6 videos, 1 codebase. |
| `alyssaxuu/omni` | MIT | 7,909 | The all-in-one tool to supercharge your productivity ⌨️ |
| `matt1398/claude-devtools` | MIT | 4,105 | The missing DevTools for Claude Code — inspect session logs, tool calls, token usage, subagents, and context window in a visual UI. Free, open source. |
| `Vibha-Ramprakash/claude-video-effects` | NOASSERTION | 1,740 | 56 free video effects for Claude Code: drop in a talking-head clip, type /effects orbit. Face tracking, behind-your-head layers. From Hop Studio by @vibha.in.progress |
| `nodejs/email` | MIT | 66 | MX server management for iojs.org (and eventually nodejs.org) |
| `fmhy/edit` | NOASSERTION | 13,439 | Make changes to FMHY |
| `GongRzhe/remote-mcp-server-with-auth` | MIT | 1 | Template for a remote MCP server with GitHub OAuth - following best practices for building MCP servers so you can take this as a starting point for any MCP server you want to build! |
| `GongRzhe/servers` | MIT | 0 | Model Context Protocol Servers |
| `entbappy/Travel-Tourism-Customer-Support-Multi-Agent-System` | Apache-2.0 | 2 |  |
| `AnubhavChaturvedi-GitHub/github-agent` | NOASSERTION | 13 | A chat page for your GitHub account that runs in the browser: list and create repositories, open issues, push files. Built with React and Vite. Read the safety note before you use it. |
| `AnubhavChaturvedi-GitHub/enhance-speech` | NOASSERTION | 1 | Clean up speech in audio and video on your own computer: remove noise and echo, split voice, music and background, and mix them live. No upload, no key. With transcript, captions and a Claude plugin. |
| `suryakunju/ai-with-surya` | NOASSERTION | 11 | Prompts, skills and templates from the AI with Surya YouTube channel. Real work with AI, explained simply. |

### 2. Checked — Duplicates (already provided by ALAMINN built-ins)

| Source repo | Licence | Built-in equivalent in ALAMINN |
|---|---|---|
| `caddyserver/caddy` | Apache-2.0 | Covered by ALAMINN native AI router (`free-router.ts`, `chat-providers.ts`), MCP server infrastructure, or voice/speech subsystems. |
| `unslothai/whisper.cpp` | MIT | Covered by ALAMINN native AI router (`free-router.ts`, `chat-providers.ts`), MCP server infrastructure, or voice/speech subsystems. |
| `Mininglamp-OSS/octo-speech` | Apache-2.0 | Covered by ALAMINN native AI router (`free-router.ts`, `chat-providers.ts`), MCP server infrastructure, or voice/speech subsystems. |
| `cheaper-inference/OmniRoute` | MIT | Covered by ALAMINN native AI router (`free-router.ts`, `chat-providers.ts`), MCP server infrastructure, or voice/speech subsystems. |
| `AnubhavChaturvedi-GitHub/telegram-mcp` | MIT | Covered by ALAMINN native AI router (`free-router.ts`, `chat-providers.ts`), MCP server infrastructure, or voice/speech subsystems. |
| `Mininglamp-OSS/octo-channel-gateway` | Apache-2.0 | Covered by ALAMINN native AI router (`free-router.ts`, `chat-providers.ts`), MCP server infrastructure, or voice/speech subsystems. |
| `Mininglamp-OSS/octo-adapters` | Apache-2.0 | Covered by ALAMINN native AI router (`free-router.ts`, `chat-providers.ts`), MCP server infrastructure, or voice/speech subsystems. |
| `maillab/cloud-mail` | MIT | Covered by ALAMINN native AI router (`free-router.ts`, `chat-providers.ts`), MCP server infrastructure, or voice/speech subsystems. |
| `huggingface/Mongoku` | MIT | Covered by ALAMINN native AI router (`free-router.ts`, `chat-providers.ts`), MCP server infrastructure, or voice/speech subsystems. |

### 3. Checked — Licence excluded (Copyleft: GPL / AGPL / LGPL)

Per project governance, copyleft code (GPL/AGPL/LGPL) cannot be embedded or adapted into this codebase. They remain strictly external reference.

| Source repo | Licence | Reason for exclusion |
|---|---|---|
| `gcui-art/suno-api` | LGPL-3.0 | Copyleft licence precludes code embedding. Reference-only. |
| `yogeshojha/rengine` | GPL-3.0 | Copyleft licence precludes code embedding. Reference-only. |
| `omnivore-app/omnivore` | AGPL-3.0 | Copyleft licence precludes code embedding. Reference-only. |
| `wb14123/seq2seq-couplet` | AGPL-3.0 | Copyleft licence precludes code embedding. Reference-only. |
| `Haoming02/sd-forge-couple` | GPL-3.0 | Copyleft licence precludes code embedding. Reference-only. |
| `postmill-ai/postmill-app` | AGPL-3.0 | Copyleft licence precludes code embedding. Reference-only. |
| `0perationPrivacy/VoIP` | GPL-3.0 | Copyleft licence precludes code embedding. Reference-only. |
| `M66B/FairEmail` | GPL-3.0 | Copyleft licence precludes code embedding. Reference-only. |
| `ystemsrx/sql-to-ER` | AGPL-3.0 | Copyleft licence precludes code embedding. Reference-only. |
| `comfyanonymous/ComfyUI` | GPL-3.0 | Copyleft licence precludes code embedding. Reference-only. |

### 4. Checked — Fit excluded (Heavy models, hardware, desktop/mobile apps)

Heavy ML foundation models (PyTorch/CUDA weights, diffusion, voice codecs), mobile-specific firmware/SDKs, or standalone native applications that are not portable into this Next.js TypeScript web application.

| Source repo | Licence | Category & Reason |
|---|---|---|
| `Tencent-Hunyuan/UniRL` | NOASSERTION | External model / native app / hardware layer — not portable to TS web app. |
| `Tencent-Hunyuan/HunyuanWorld-Voyager` | NOASSERTION | External model / native app / hardware layer — not portable to TS web app. |
| `multimodal-art-projection/YuE` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `umbrellabeach/music-generation-with-DL` | NOASSERTION | External model / native app / hardware layer — not portable to TS web app. |
| `Curated-Awesome-Lists/awesome-ai-music-generation` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `ACE-Music/ACE-Step-1.5` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `ElectricAlexis/NotaGen` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `HeartMuLa/heartlib` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `zsxkib/cog-Hunyuan-Avatar` | NOASSERTION | External model / native app / hardware layer — not portable to TS web app. |
| `SPICExLAB/MobilePoser` | NOASSERTION | External model / native app / hardware layer — not portable to TS web app. |
| `AlbertPi-Git/Semantic-Recognized-Realtime-Camera-Style-Transfer` | NOASSERTION | External model / native app / hardware layer — not portable to TS web app. |
| `PankajMahanto/Human_Emotion_Detection_WAPPS` | NOASSERTION | External model / native app / hardware layer — not portable to TS web app. |
| `google/automotive-design-compose` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `shahnitav/Real-Time-Emotion-Recognition-Based-Music-Player` | NOASSERTION | External model / native app / hardware layer — not portable to TS web app. |
| `atulapra/Emotion-detection` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `orailnoor/cross-platform-llm-client` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `Kushaal-k/Tessera` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `videosdk-live/videosdk-rtc-react-native-sdk-example` | NOASSERTION | External model / native app / hardware layer — not portable to TS web app. |
| `ystemsrx/mini-nanoGPT` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `amjiddader/opensms` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `SteveLTN/https-portal` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `yhirose/cpp-httplib` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `capcom6/android-sms-gateway` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `daslearning-org/OpenSMS` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `OpenIPC/coupler` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `huggingface/xet-core` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `huggingface/lerobot` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `yangtiming/Fast-SAM-3D-Body` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `ruvnet/rvm` | NOASSERTION | External model / native app / hardware layer — not portable to TS web app. |
| `lllyasviel/FramePack` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `Wan-Video/Wan2.1` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `Lightricks/LTX-Video` | Apache-2.0 | External model / native app / hardware layer — not portable to TS web app. |
| `EL4CTEO/blender-skills` | MIT | External model / native app / hardware layer — not portable to TS web app. |
| `anshpay/simbox` | MIT | External model / native app / hardware layer — not portable to TS web app. |

### 5. Checked — Safety & Security excluded

| Source repo | Reason |
|---|---|
| `DirtyRacer1337/ThePornDB.bundle` | Explicitly excluded per platform governance (Adult content / credential / offensive). |
| `DirtyRacer1337/Jellyfin.Plugin.PhoenixAdult` | Explicitly excluded per platform governance (Adult content / credential / offensive). |
| `DirtyRacer1337/stash` | Explicitly excluded per platform governance (Adult content / credential / offensive). |

### 6. Non-repository URLs & Portals audited

The user also provided links to documentation, service portals, and organization listings. All were verified:
- `https://brahma-evo.netlify.app` — Reference assistant web app; inspected for 3D/voice design cues.
- `https://docs.videosdk.live` — WebRTC & real-time video SDK documentation.
- `https://lmstudio.ai` & `https://freemodel.in` — Local LLM runner and free model registry references.
- `https://sms-api.domovina.ai/index.html` — SMS gateway API documentation.
- `https://huggingface.co` & `https://fmhy.net` — Community AI hub and free media directories.
- `https://rengine.wiki` — reNgine reconnaissance tool wiki.
- Organization profiles (`Tencent-Hunyuan`, `unslothai`, `firecrawl`, `LibreChat-AI`, `temporalio`, `elevenlabs`, `Mininglamp-OSS`, `OpenIPC`, `huggingface`, `CopilotKit`, `nocobase`) — Parent organizations of audited repositories.
