# ALAMINN External Integration Registry

**Review date:** 2026-12-27 (UTC)
**Branch:** `arena/3b078440-alaminn` (base `de04def0412d8d0a4debdc412e3c8959077de059`)
**Source snapshots:** shallow clones in `external-repos/` (git-excluded through `.git/info/exclude`; not submodules; no source committed to ALAMINN).

> Evidence boundary: static inspection of pinned clones, local dependency installs, and local unit tests only. No external provider account was contacted, no production/staging system, database, or deployment was touched, and no message, post, or payment was made. Brahma projects were **not executed**.

## 1. Source inventory (exact commits and licenses)

| Source | Commit (HEAD of shallow clone) | Commit date | License (file/metadata) | Runtime | Disposition |
|---|---|---|---|---|---|
| `titechprabhasolutions/Brahma-Ai-Evo` | `3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6` | 2026-11-17 | **Brahma AI Evo Source-Available Personal Use License v2.0 (Strict Non-Distribution)** | Windows Python desktop | **Blocked — reference only.** Licence grants personal, non-commercial use only; prohibits distribution, derivatives, and commercial/business use. Code cannot be copied into ALAMINN. |
| `titechprabhasolutions/Brahma-AI---Lite` | `29d3fb1446538c55dd92bd15543b6dace7129641` | 2026-07-25 | Brahma Source-Available License v1.0 | Windows Python desktop (PyQt6, pywinauto, pycaw) | **Blocked — reference only** pending owner legal decision (licence is not OSI-open; restricts rebranding and redistribution; internal business use allowed). |
| `titechprabhasolutions/Brahma-Echo` | `33d758bdf976f2bc65abe2d45d3cc65a350d1567` | 2026-11-17 | Brahma Source-Available License v1.0 | Windows Python desktop | **Blocked — reference only** pending owner legal decision (same licence as Lite). Voice/desktop capability is Windows-only and needs a microphone/GUI host. |
| `titechprabhasolutions/Brahma-sol` | `aa849abf643e02239e64bb6532b980c4a8b14ad9` | 2026-11-19 | **GPL-3.0** | Windows Python desktop, 3D avatar | **Not integrated.** Copyleft; incorporating code would impose GPL-3.0 on ALAMINN distributions. Licence approval required before any use (none given). |
| `titechprabhasolutions/Brahma-AI` | `3ac373a7e96e038f49b4f1e3261d9e882b5adf25` | 2026-05-17 | MIT (Copyright 2026 Brahma AI) | Windows Python + Electron; `browser-agent/` is Node.js (≈874 LOC, Playwright-style automation) | **Reference only.** MIT permits reuse with notice, but the browser agent is tied to its own agent/memory/profile model; ALAMINN has no browser-automation host yet. Re-evaluate if browser automation is approved. |
| `titechprabhasolutions/Brahma-AI---Modular-Chrome-OS` | `af49aff89d828e96ec64d59c9fa3a88978dd1dc0` | 2026-09-27 | MIT | Browser extension (Vite/React/Three/Gemini SDK) | **Not integrated.** Client-side Chrome extension with a separate AI model path; no ALAMINN capability gap it fills. |
| `titechprabhasolutions/titechprabhasolutions` | `a73b5e1e0121c8cb78579711687602f95a8fb348` | 2026-11-17 | **None** | Profile README only | **Not applicable.** No code. |
| `Cerebras/cerebras-cloud-sdk-node` | `9c275652b6149284dbd17e8b19d8b48179f65b7c` | 2026-11-25 | **Apache-2.0** | Node/TypeScript SDK v1.92.0 | **Adapter (implemented)** — see §3. SDK **not** added as a dependency. |

Notes on the Brahma set:
- Every Brahma repo is a Windows desktop application (`comtypes`, `pycaw`, `pywinauto`, `win10toast`, PyQt6, `pyautogui`). None can run on ALAMINN's Linux server hosts.
- `requirements.txt` in Evo/Echo/sol/Lite pulls in automation, webcam (`opencv`, `mediapipe`), and social-account libraries (`instagrapi`, `discord.py`). Each is a separate security and privacy review item, not a drop-in dependency.
- Evo, Lite, and Echo were not executed; no dependency audit was run against them. Their code was reviewed only for licence and runtime shape.

## 2. Integration registry (capability → method → gate)

| Requested capability | Source | Method | Status | Blocker / gate |
|---|---|---|---|---|
| Autonomous coding & skill management | Brahma-Ai-Evo | Reference only | **Not implemented** | Licence prohibits copying/derivatives/commercial use. A new, original sandboxed code-execution tool would need an isolated runner (not the ALAMINN app host) and explicit owner approval. |
| Natural voice & desktop interaction | Brahma-Echo, Brahma-AI---Lite | Optional desktop app (Windows only) | **Not implemented** | Licence decision required; Windows desktop host, microphone, and Gemini/OpenRouter keys are external dependencies; ALAMINN has no desktop client. |
| Browser automation | Brahma-AI (MIT) `browser-agent/` | Isolated service | **Not implemented** | Needs a sandboxed headless-browser worker with egress allowlist, no access to ALAMINN DB/secrets, and an approval gate for form submission/posting. Not built in this change. |
| Embodied 3D/companion | Brahma-sol | Reference only | **Not implemented** | GPL-3.0; licence approval and a product decision required. |
| Cerebras provider | Cerebras Node SDK (Apache-2.0) | Provider adapter in existing AI gateway | **Implemented and tested** (see §3) | Live Cerebras calls not verified (no outbound access to `api.cerebras.ai` in this sandbox). |

ALAMINN's existing identity, RBAC, task engine, API keys, and provider router remain the only ones. No duplicate agent runtime, memory store, gateway, or auth system was created.

## 3. Cerebras adapter — what exists and what changed

**Existing (verified in code):**
- `src/lib/ai/free-providers.ts` — `cerebras` provider spec: `CEREBRAS_API_KEY`, default base `https://api.cerebras.ai/v1`, tool calling enabled, SSRF-validated base-URL override via `validateProviderBaseUrl`.
- `src/lib/ai/free-router.ts` — generic OpenAI-compatible call `POST {base}/chat/completions`, Bearer auth, DNS-pinned request (`pinnedConfiguredRequest`), 429 cooldown, fallback chain.
- Encrypted-at-rest key storage through the existing settings path (`encryptStoredAiSecret`).

**Cross-checked against the Cerebras SDK (commit `9c27565`):**
- SDK default host `https://api.cerebras.ai`, endpoint `POST /v1/chat/completions` (`openapi.yml`). ALAMINN's URL resolves to the same path. ✔
- The SDK was **not** added as a dependency. Using it would bypass ALAMINN's SSRF pinning and admin base-URL validation. ✔ (intentional)

**Changed in this branch:**
- `tests/unit/cerebras-provider.test.ts` (new, 3 tests): registration/defaults; rejection of HTTP, loopback, and metadata base-URL overrides; authenticated request to `https://api.cerebras.ai/v1/chat/completions` with the router returning a Cerebras completion.

**Not changed (deliberately):** model IDs (`llama3.1-8b`, `llama-3.3-70b`, `qwen-3-235b-a22b-instruct-2507`, …). The SDK spec contains no model catalogue, and live model availability cannot be verified from this sandbox. Verify against `GET /v1/models` with an owner-held test key before relying on them.

## 4. Verification evidence

| Check | Result |
|---|---|
| `npm ci --ignore-scripts` (pinned lockfile) | Exit 0 |
| `node scripts/prisma-generate.mjs generate` (WASM generator; native engine download blocked by sandbox) | Exit 0 |
| `npx eslint tests/unit/cerebras-provider.test.ts` | Clean |
| `npx vitest run cerebras-provider + free-ai-agents + inference-engine` | 3 files passed |

Not run in this change: full `npm run typecheck`, `npm run test:unit`, `npm run test:disposable`, `npm run build`, Playwright E2E, and any live provider call. Native Prisma engines and the external binary CDN are not reachable from the sandbox.

## 5. Database impact

**None.** No Prisma schema, migration, seed, or stored record was changed. Cerebras reuses the existing `Setting` keys (`ai.free.*`) and `CEREBRAS_API_KEY` configuration.

## 6. API documentation

**No new endpoints.** Cerebras is reachable through existing AI gateway routes (`/api/v1/admin/alamin-ai`, `/api/v1/ecosystem/copilot`, and the `/admin/ai-providers` connection test) once `CEREBRAS_API_KEY` is set and the provider is enabled. Set the base URL only via `CEREBRAS_BASE_URL` (HTTPS, public host).

## 7. Deployment configuration

No deployment file, Docker image, `.env` template, or service was changed. To enable Cerebras in an environment, an owner must set `CEREBRAS_API_KEY` (and optionally `CEREBRAS_BASE_URL`) through their existing secret store. This is an owner-authorised production action and was not performed.

## 8. Security review (summary)

- **Licence:** Evo, Lite, Echo, sol, and Chrome-OS not copied into ALAMINN. Brahma-AI (MIT) not copied. Cerebras (Apache-2.0) referenced only.
- **Secrets:** no credential, token, or key was read, written, or logged. `CEREBRAS_API_KEY` is used only through the existing encrypted settings path.
- **SSRF:** Cerebras base URL override is HTTPS-only, rejects loopback, link-local, and metadata hosts, and uses DNS-pinned requests.
- **Isolation:** no external agent was started, and no Brahma process runs in ALAMINN.
- **Not reviewed:** transitive dependency vulnerabilities of the Brahma repos (their `package.json`/`requirements.txt` were not audited), and Cerebras account-side data retention terms (vendor contract question).

## 9. Remaining blockers and owner decisions

1. **Licence decision — Brahma Source-Available (Echo, Lite):** is ALAMINN's use permitted under "internal business purposes", and does it count as a commercial product? Legal review required.
2. **Licence decision — Brahma-sol (GPL-3.0):** approve or decline. Default: decline.
3. **Brahma-Ai-Evo:** personal-use licence. Requires a commercial licence from the copyright holder before any use. Default: not integrated.
4. **Browser automation (Brahma-AI, MIT):** approve building an isolated browser worker (new service, egress allowlist, approval gate for submissions).
5. **Desktop voice (Echo/Lite):** requires a Windows desktop client decision. Out of scope for the Linux server app.
6. **Live Cerebras verification:** needs an owner-authorised test key and an outbound-allowed environment.
7. **Full gate run:** `npm run typecheck`, `npm run test:unit`, `npm run test:disposable`, and `npm run build` are not complete in this sandbox (native Prisma engines unavailable). CI must run them.
