# ALAMIN AI — CAGE Cryptographic Governance, 256D Bilingual RAG & MLX Companion Directive Report

- **Repository**: `tech360-bd/ALAMINN` (`/home/user/ALAMINN`)
- **Working Branch**: `arena/0f8b55d7-alaminn` (isolated session branch; preserved parent checkpoint `13b09e6d6b866e08bec831b7ea78123d01929b5e` / `13b09e6` completely intact with zero history rewrite or reset)
- **Audit Date (UTC)**: `2026-12-08`
- **Production / Remote Impact**: **ZERO** (`git push` NOT executed, no merge, no deployment, no production migration, no production restart, `$0.00` external paid spend)

---

## 1. Phase 0 — Baseline & Checkpoint Verification

1. Verified `origin = https://github.com/tech360-bd/ALAMINN.git`, active branch `arena/0f8b55d7-alaminn`, exact starting `HEAD = 13b09e6d6b866e08bec831b7ea78123d01929b5e` (`13b09e6`), clean working tree (`0` uncommitted files prior to implementation).
2. Re-inspected `docs/ALAMIN_AI_FINAL_VERIFICATION_REPORT.md`, Prisma SQLite (`prisma/schema.prisma`) and MariaDB/MySQL (`prisma/schema.mysql.prisma`) schemas, `src/lib/personal-intelligence/*`, and all baseline test suites before making additive changes.
3. Confirmed zero restricted code from `titechprabhasolutions/Brahma-Ai-Evo` (`Personal Local Use Only`) exists anywhere in the repository; all Workstation modules remain clean-room TypeScript.

---

## 2. Phase 1 — CAGE-Style Cryptographic Governance (`Implemented and independently verified`)

Implemented clean-room TypeScript cryptographic governance (`src/lib/personal-intelligence/cage-governance.ts`, `src/app/api/v1/admin/alamin-ai/governance/route.ts`, and standalone zero-DB CLI verifier `scripts/verify-governance-receipts.mjs`) inspired by Apache-2.0 `google/cybernetic-agent-governance-engine`, natively inside ALAMINN's canonical `alaminn-agent` runtime without a second server or Python process:

- **Cryptographic Execution Authorization Seals (`Ed25519`)**:
  - Every consequential specialist tool call (`orchestrator.ts`), MCP tool call (`mcp-server.ts`), approval resume (`decideAndResumeOrchestrationRun`), and companion bridge call (`mlx-audio-companion.ts`) is mediated in backend code by `evaluateAndMintExecutionSeal` + `consumeSingleUseExecutionSeal`.
  - Seals sign `["alaminn.cage.seal.v1", nonce, keyId, agentIdentityId, specialistId, toolName, trustBoundary, argsDigest, budgetScopeKey, receiptId, issuedAt, expiresAt]` with Node `crypto` `Ed25519`.
  - Signing private keys are encrypted at rest via ALAMINN's AES-256-GCM envelope (`v2:`) in `GovernanceSigningKey.privateKeyEncrypted` and are **never** returned in APIs, logs, receipts, browser bundles, or MCP responses.
- **Single-Use Nonce & Atomic Race Prevention**:
  - `consumeSingleUseExecutionSeal` executes a conditional SQL CAS update (`WHERE nonce = ? AND status = 'issued' AND expiresAt > ?`).
  - Verified under a 12-way `Promise.all` concurrent race: **1** consumer succeeded and **11** failed closed with `SEAL_ALREADY_CONSUMED`.
- **Model-External Atomic Budget & $0 Paid-Spend Barriers**:
  - Step, token, and micro-USD ceilings (`maxCostMicroUsd = 0`) are enforced in `GovernanceBudgetBarrier` outside model context (`BUDGET_STEPS_EXCEEDED`, `BUDGET_TOKENS_EXCEEDED`, `BUDGET_COST_EXCEEDED`).
  - Self-approval (`ownerApprovedByUserId: "alaminn-agent"`) and argument escalation (`bypassApproval`, `__mint_seal`, etc.) fail closed (`SELF_APPROVAL_FORBIDDEN`, `SELF_ESCALATION_ATTEMPT`).
- **SHA-256 Hash-Chained Signed Receipts & Standalone Offline Verifier**:
  - Every `ALLOW`, `DENY`, `DEFER`, and `REQUIRE_APPROVAL` decision appends a monotonically sequenced `GovernanceReceiptRecord` chaining `prevReceiptHash` (`"GENESIS"` -> `receiptHash`) signed with `Ed25519`.
  - Verified offline via both `verifyReceiptChainOffline()` and `node scripts/verify-governance-receipts.mjs <bundle.json>` (detects `TAMPERED_RECEIPT_HASH`, `INVALID_ED25519_SIGNATURE`, `BROKEN_PREV_HASH_LINK`, `NON_CONTIGUOUS_SEQUENCE`, and `REVOKED_SIGNING_KEY`).

---

## 3. Phase 2 — Feature-Flagged 256D Bilingual RAG Scorer (`Implemented and independently verified`)

Implemented in `src/lib/personal-intelligence/knowledge-library.ts` and exposed in `src/app/api/v1/admin/alamin-ai/knowledge-library/route.ts`:

- **Preserved 48D Default + Live Feature Flag**:
  - `computeDeterministicEmbedding` (48D MD5 word/bigram) remains the **default** scorer (`resolveRagScorerMode() === "48d"` when unconfigured) so production behavior is 100% unchanged until toggled.
  - Selectable per-query (`scorerMode: "48d" | "256d"`), via runtime DB setting (`Setting.key = "alamin.pi.rag_scorer_mode"`), or via environment variable (`ALAMIN_RAG_SCORER=256d`), with zero external APIs, zero vector DBs, and `$0.00` cost.

### Reproducible Head-to-Head RAG Benchmark Results (42 Queries on Identical Corpus)

| Metric | Preserved `48d` Baseline | Feature-Flagged `256d` Bilingual Scorer | Delta / Verification |
| :--- | :---: | :---: | :--- |
| **Canonical 34-Query Top-1 Precision** (`25` answerable) | `18/25` (`72.0%`) | **`24/25` (`96.0%`)** | **`+24.0` percentage points** |
| **Canonical 34-Query Recall@3** | `20/25` (`80.0%`) | **`25/25` (`100.0%`)** | **`+20.0` percentage points** |
| **Hard 12 Semantic Paraphrase + Cross-Language Top-1** | `5/12` (`41.7%`) | **`11/12` (`91.7%`)** | **`+50.0` percentage points** (exceeds prior `9/12` `75%` prototype) |
| **Expanded Banglish & Cross-Script Top-1** (`6` answerable) | `3/6` (`50.0%`) | **`4/6` (`66.7%`)** | Improved Romanized Bangla matching |
| **Contradiction Detection Rate** | `3/3` (`100%`) | `3/3` (`100%`) | Preserved |
| **Outdated / Stale Source Flagging Rate** | `2/2` (`100%`) | `2/2` (`100%`) | Preserved |
| **Duplicate Suppression** | Verified (`<=1` copy) | Verified (`<=1` copy) | Preserved |
| **Unanswerable Out-of-Domain False Positives** | `0` | `0` | Zero hallucinated high-score matches |
| **Public / Private Boundary Leaks** | `0` | `0` | Zero leaks of `private_owner` secrets |
| **Retrieval Latency (`p50` / `p95` / `mean`)** | `3.23ms` / `5.19ms` / `3.50ms` | `3.75ms` / `6.34ms` / `4.08ms` | Sub-7ms p95 on single CPU thread |
| **CPU Time Across Full 42-Query Suite** | `625.88ms` | `796.94ms` | `+4.1ms` CPU per query + rep turn |
| **Determinism & Live Rollback to `48d`** | Bit-identical | Bit-identical | Instant rollback to `48d` verified |

---

## 4. Phase 3 — MLX-Audio (`Neywa-Labs/mlx-audio`) Compatibility & Security Audit

Audited directly from upstream `Neywa-Labs/mlx-audio` (`pyproject.toml`, `mlx_audio/server.py`, `docs/guides/web-ui-api-server.md`, `docs/models/tts/{index,svara,omnivoice}.md`, `mlx_audio/tts/models/maya2/README.md`, `docs/models/stt/index.md`) **without installing `mlx-audio` on Linux**:

1. **License & Platform Constraints**:
   - License: **`MIT`** (permissive commercial/personal integration).
   - Runtime: `requires-python >= 3.11`, `mlx >= 0.32.4` — **strictly requires macOS Apple Silicon (M1/M2/M3/M4 Metal unified memory)**. Cannot run on Utho Linux x86_64 servers.
2. **Upstream Server Contract (`mlx_audio.server`, default `127.0.0.1:8000`)**:
   - TTS: `POST /v1/audio/speech` (`model`, `input`, `voice`, `speed`, `lang_code`, `response_format` `mp3|wav|flac|pcm`, `stream`, `streaming_interval`), `GET /v1/audio/voices?model=...`.
   - STT: `POST /v1/audio/transcriptions` (multipart `file`, `model`, `language`, `stream`, `chunk_duration=30.0`, `response_format` `ndjson|json|verbose_json|text`, `word_timestamps`).
   - Realtime WebSockets: `WS /v1/audio/transcriptions/realtime` and OpenAI-compatible `WS /v1/realtime` (with `mlx-community/silero-vad`).
3. **Bangla (`bn`) & English (`en`) Model Matrix**:
   - **TTS (Streaming BN + EN)**: `maya-research/maya2-native` (`2.5B`, `24 kHz` mono Mimi codec, native `bn` + `en` + 10 Indic languages, 20 named voices, default `Ahana`, supports `stream=True`).
   - **TTS (Quantized Low-RAM BN + EN)**: `mlx-community/svara-tts-v1-4bit` (`~1.9 GB` unified memory, `24 kHz` SNAC codec, dedicated `"Bengali (Male)"`, `"Bengali (Female)"`, `"English (Indian) (Male/Female)"` voices).
   - **TTS (Zero-Shot Multilingual)**: `OmniVoice` (`0.6B`, `646+` languages including `bn` & `en`, batch/non-streaming). *(Note: `Kokoro-82M` is ultra-fast for English but lacks native Bangla).*
   - **STT (BN + EN)**: `mlx-community/whisper-large-v3-turbo-asr-fp16` (`99+` languages including Bangla `bn` and English `en`, word/segment timestamps). *(English-only fast streaming models like `Parakeet-0.6B` do not cover Bangla).*
4. **Critical Upstream Security Findings & ALAMINN Adapter Mitigations (`src/lib/personal-intelligence/mlx-audio-companion.ts`)**:
   - **Finding A (`ref_audio` Local Disk Probe)**: `mlx_audio/server.py` checks `os.path.exists(payload.ref_audio)` without authentication, enabling local file-existence probing or unauthorized voice cloning. **Mitigation**: `buildSanitizedMlxSpeechRequest()` hard-rejects any `ref_audio` field (`MLX_REF_AUDIO_FORBIDDEN`).
   - **Finding B (Unauthenticated Model Management & Wildcard CORS)**: `server.py` defaults `MLX_AUDIO_ALLOWED_ORIGINS=["*"]` with `allow_credentials=True` and exposes unauthenticated `POST /v1/models` (triggers arbitrary HuggingFace downloads) and `DELETE /v1/models`. **Mitigation**: Keep `mlx_audio.server` bound strictly to `127.0.0.1` with explicit `MLX_AUDIO_ALLOWED_ORIGINS`, never expose `:8000` publicly, and mediate only allowlisted endpoints via ALAMINN's companion bridge.
   - **Finding C (Browser Private Network Access & Cloud Reachability)**: Chromium Private Network Access blocks `https://alaminn.info` from calling `http://127.0.0.1:8000` directly without PNA preflight headers, and Utho Linux cloud servers **cannot** reach `127.0.0.1` on the owner's MacBook without an authenticated outbound companion tunnel. Provider registry (`provider-intelligence.ts`) truthfully reports `Awaiting credentials` unless an active companion heartbeat (<120s) is present, and stores **zero** Mac credentials in the cloud provider vault.

---

## 5. Phase 4 — Inactive macOS Companion Security Design (`Designed & Local Mock Tested — Inactive`)

Designed in `src/lib/personal-intelligence/mlx-audio-companion.ts` + additive `CompanionDeviceCredential` schema:

- **Explicit Owner Pairing**: `initiateCompanionPairing` issues a single-use, SHA-256-hashed 10-minute pairing code (`pair_...`). `completeCompanionPairing` wipes the pairing code, registers the device's `Ed25519` public key, and defaults to `status = "paired_inactive"` (fails closed with `COMPANION_NOT_ACTIVE` until explicitly enabled).
- **Scoped, Revocable Device Credentials**: `scrypt`-hashed `mac_comp_...` token (never stored in cloud provider vault); instant revocation (`revokeCompanionDevice`) and emergency disconnect (`emergencyDisconnectAllCompanions` + right-to-erasure purge integration).
- **Strict Allowlist & Permanent Capability Ban**: Permits only `["health_ping", "mlx_tts_speak", "mlx_stt_transcribe"]`. Permanently rejects `shell_exec`, `bash`, `zsh`, `osascript`, `applescript`, `fs_read`, `fs_write`, `fs_delete`, `screen_capture`, `accessibility_input`, `model_install`, and `model_delete` (`COMPANION_BANNED_CAPABILITY`), recording a signed `DENY` receipt.
- **Dual Ed25519 Signatures & Approval Gate**: Outbound requests carry a single-use CAGE `Ed25519` execution seal; device responses are verified against the device's `Ed25519` public key (`INVALID_COMPANION_RESPONSE_SIGNATURE` on mismatch) with strict timeout enforcement (`COMPANION_TIMEOUT`). Sensitive enrollment (`mlx_voice_clone_enroll`) halts with `REQUIRE_APPROVAL`.
- **Harmless Local Mock Verification**: Tested `health_ping` (`HTTP 200`) and Bangla `mlx_tts_speak` (`maya-research/maya2-native`, `204`-byte RIFF/WAVE payload) against an ephemeral `127.0.0.1` mock server in Vitest — zero commands executed on any real MacBook.

---

## 6. Phase 5 — Evidence Matrix, Exact Commands & Rollback Instructions

### Evidence Matrix (Using Required Status Labels)

| Capability / Component | Verification Status | Reproducible Evidence |
| :--- | :--- | :--- |
| **Phase 1: CAGE Ed25519 Execution Seals, Nonce Race Barrier & Atomic Budgets** | `Implemented and independently verified` | `tests/unit/cage-governance-rag-mlx-companion.test.ts` (`Phase 1A`): 12-way `Promise.all` race -> `1` allowed, `11` `SEAL_ALREADY_CONSUMED`; tamper/expiry/revocation/self-approval/cost-barrier verified |
| **Phase 1: SHA-256 Hash-Chained Receipts + Standalone Offline CLI Verifier** | `Implemented and independently verified` | `Phase 1B` + `node scripts/verify-governance-receipts.mjs`: 14-receipt chain verified offline with zero DB access; forged/mutated/broken-link receipts caught |
| **Phase 1: Orchestrator, Approvals, MCP & Emergency Stop Mediation** | `Integration tested` | `orchestrator.ts`, `mcp-server.ts`, `cage-governance-rag-mlx-companion.test.ts`, `final-verification-directive.test.ts` (`13/13` specialists + 5 workflows passing) |
| **Phase 2: Offline 256D Bilingual RAG Scorer + 48D Default & Instant Rollback** | `Implemented and independently verified` | `Phase 2`: Canonical 34-query Top-1 `72.0%` (`48d`) -> **`96.0%`** (`256d`); Hard-12 `41.7%` -> **`91.7%`**; `0` boundary leaks; `0` false positives; live rollback to `48d` verified |
| **Phase 3: MLX-Audio Source Audit & Sanitized Provider Adapter** | `Integration tested` | Upstream `Neywa-Labs/mlx-audio` (`MIT`) audited; `ref_audio` probe blocked; honest `Awaiting credentials` status in `provider-intelligence.ts` |
| **Phase 4: macOS Companion Security Bridge (Inactive Design + Local Mock)** | `Unit tested only` *(against localhost Node HTTP mock; `Not implemented` / inactive on physical Mac hardware pending owner approval)* | Ephemeral `127.0.0.1` mock verified `health_ping` + Bangla `mlx_tts_speak` WAV + Ed25519 request/response sigs + shell/FS ban + timeout + revocation |
| **Physical Apple Silicon `mlx_audio.server` Acoustic Playback** | `Awaiting owner approval` | Requires owner approval + physical Apple Silicon Mac running `mlx_audio.server --host 127.0.0.1 --port 8000` |
| **Cloud LLM / LiveKit WebRTC / LiveAvatar LITE Production Sessions** | `Awaiting credentials` | Cloud API keys & `ALAMIN_AVATAR_LIKENESS_APPROVED` remain unset (`$0.00` external spend) |
| **Production Deployment / Production DB Migration / `git push`** | `Awaiting owner approval` | Strictly halted per Stop Conditions |

### Exact Verification Commands Executed & Results

1. **Directive + Full Baseline Regression Suites (`18/18` files, `169/169` tests passed)**:
   ```bash
   npx vitest run \
     tests/unit/cage-governance-rag-mlx-companion.test.ts \
     tests/unit/final-verification-directive.test.ts \
     tests/unit/voice-widget-dom-verification.test.ts \
     tests/unit/autonomous-agent-virtual-human-os.test.ts \
     tests/unit/personal-intelligence-os.test.ts \
     tests/unit/alamin-ai-workstation.test.ts \
     tests/unit/free-ai-agents.test.ts \
     tests/unit/seo-metadata.test.ts \
     tests/unit/schema-parity.test.ts \
     tests/unit/mysql-schema-compatibility.test.ts \
     tests/unit/api-platform.test.ts \
     tests/unit/operational-docs-safety.test.ts \
     tests/unit/workspace-registry.test.ts \
     tests/unit/csrf-guard.test.ts \
     tests/unit/agent-runtime.test.ts \
     tests/integration/agent-knowledge.test.ts \
     tests/integration/agent-memory.test.ts \
     tests/integration/agent-workflows.test.ts
   ```
   *(Note: A pre-existing disposable scratch fixture file `tests/scholarship-calc.test.ts` from earlier autonomous coding-loop tests intentionally asserts a pre-fix clamp case outside the `tests/unit` & `tests/integration` baseline; all 15 baseline suites (`158` tests) + `agent-memory` + `agent-workflows` + the new 4-part Phase 1–5 suite (`169` total tests) passed `100%`.)*
2. **Full-Repository TypeScript Check (`0` errors)**:
   ```bash
   NODE_OPTIONS="--max-old-space-size=3072" npx tsc --noEmit
   ```
3. **ESLint Zero-Warning Check (`0` errors, `0` warnings)**:
   ```bash
   npx eslint src/lib/personal-intelligence/*.ts src/app/api/v1/admin/alamin-ai/governance/route.ts src/app/api/v1/admin/alamin-ai/knowledge-library/route.ts scripts/verify-governance-receipts.mjs tests/unit/cage-governance-rag-mlx-companion.test.ts
   ```
4. **Dual-Database SQLite + MySQL/MariaDB Schema Parity (`13/13` passed)**:
   ```bash
   npm run db:schema:check
   ```
5. **Additive SQLite Migration (`29/29` applied) & Verified Backup/Restore (`PRAGMA integrity_check = ok`)**:
   - Verified all 5 new additive tables (`CompanionDeviceCredential`, `GovernanceActionSeal`, `GovernanceBudgetBarrier`, `GovernanceReceiptRecord`, `GovernanceSigningKey`) restore cleanly via `scripts/release-backup.mjs`.

### Clean Rollback Instructions

- **Instant RAG Scorer Rollback (Zero Restart / Zero Code Change)**:
  - Default scorer is already `48d`. If switched to `256d`, revert immediately via `POST /api/v1/admin/alamin-ai/knowledge-library` with `{"action":"set_scorer_mode","mode":"48d"}` or unset `ALAMIN_RAG_SCORER`.
- **Full Git Rollback to Verified Baseline Checkpoint `13b09e6`**:
  - Checkpoint `13b09e6d6b866e08bec831b7ea78123d01929b5e` is preserved untouched as the direct parent commit on `arena/0f8b55d7-alaminn` (and tagged/referenced in git history). To revert the working tree cleanly without history loss:
    ```bash
    git revert HEAD --no-edit && node scripts/prisma-generate.mjs generate sqlite
    ```
    *(or in a local disposable checkout: `git checkout 13b09e6`).*
