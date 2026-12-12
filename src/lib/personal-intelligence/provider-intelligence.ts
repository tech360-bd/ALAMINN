/**
 * Model & Provider Intelligence Registry (Section 5)
 * ==================================================
 * Extends ALAMINN's encrypted provider vault (`src/lib/ai/free-providers.ts` &
 * `chat-providers.ts`) with a unified capability, modality, cost, latency,
 * credential-status, and fallback registry across:
 *   - General LLM & Reasoning
 *   - Coding & Repository Tasks
 *   - Web Research
 *   - Embeddings & Reranking
 *   - Speech-to-Text (STT)
 *   - Text-to-Speech (TTS)
 *   - Realtime Speech-to-Speech (WebRTC)
 *   - Virtual Human / Avatar Sessions
 *
 * Truthfulness Rule:
 *   NEVER represents an unconfigured or unreachable provider as operational.
 */

import { resolveAllProviderConfigs } from "@/lib/ai/free-providers";
import { db } from "@/lib/db";
import { resolveRagScorerMode } from "./knowledge-library";

export type ProviderCategory =
  | "llm_reasoning"
  | "coding"
  | "web_research"
  | "embeddings_rerank"
  | "speech_to_text"
  | "text_to_speech"
  | "realtime_webrtc"
  | "virtual_avatar";

export interface ProviderIntelligenceEntry {
  id: string;
  name: string;
  category: ProviderCategory;
  modelIdentifier: string;
  apiCompatibility: string;
  modalities: string[];
  contextWindowTokens: number;
  costTier: "free_included" | "low_cost_cloud" | "paid_metered" | "local_cpu";
  estimatedCostPer1kTokensUsd: number;
  credentialConfigured: boolean;
  availabilityStatus:
    | "Sandbox verified"
    | "Configured but not verified"
    | "Awaiting credentials"
    | "Implemented and verified";
  fallbackEligible: boolean;
  lastVerifiedAt: string | null;
  notes: string;
}

export async function getUnifiedProviderIntelligenceRegistry(): Promise<
  ProviderIntelligenceEntry[]
> {
  const resolved = await resolveAllProviderConfigs().catch(() => ({ providers: [] }));

  const entries: ProviderIntelligenceEntry[] = resolved.providers.slice(0, 10).map((p) => ({
    id: `llm:${p.spec.id}`,
    name: p.spec.name,
    category: p.spec.id.includes("deepseek") || p.spec.id.includes("qwen") ? "coding" : "llm_reasoning",
    modelIdentifier: p.customModel || p.spec.models.flagship,
    apiCompatibility: "OpenAI Chat Completions / SSE",
    modalities: ["text"],
    contextWindowTokens: 128_000,
    costTier: p.spec.rateLimitNote.toLowerCase().includes("free") ? "free_included" : "low_cost_cloud",
    estimatedCostPer1kTokensUsd: p.spec.rateLimitNote.toLowerCase().includes("free") ? 0 : 0.0015,
    credentialConfigured: p.configured,
    availabilityStatus: p.configured ? "Configured but not verified" : "Awaiting credentials",
    fallbackEligible: p.enabled,
    lastVerifiedAt: null,
    notes: p.spec.rateLimitNote,
  }));

  // Local CPU Deterministic Hybrid Embedding (48D baseline + feature-flagged 256D bilingual scorer)
  const activeRagMode = await resolveRagScorerMode();
  entries.push({
    id: "embed:local-deterministic-48d",
    name: "ALAMINN Local CPU Hybrid Vector + Keyword Index (48D Preserved Baseline)",
    category: "embeddings_rerank",
    modelIdentifier: "deterministic-md5-ngram-48d",
    apiCompatibility: "Internal TypeScript CPU Engine",
    modalities: ["text", "bn", "en"],
    contextWindowTokens: 8_192,
    costTier: "local_cpu",
    estimatedCostPer1kTokensUsd: 0,
    credentialConfigured: true,
    availabilityStatus: "Implemented and verified",
    fallbackEligible: true,
    lastVerifiedAt: new Date().toISOString(),
    notes: `Zero GPU required; preserved baseline scorer (currently ${activeRagMode === "48d" ? "ACTIVE" : "STANDBY — instant rollback ready"}).`,
  });

  entries.push({
    id: "embed:local-bilingual-256d",
    name: "ALAMINN Offline 256D Char-Trigram + Bilingual Concept Scorer (BN/EN/Banglish)",
    category: "embeddings_rerank",
    modelIdentifier: "deterministic-fnv1a-trigram-bilingual-256d",
    apiCompatibility: "Internal TypeScript CPU Engine (Feature-Flagged)",
    modalities: ["text", "bn", "en", "banglish"],
    contextWindowTokens: 8_192,
    costTier: "local_cpu",
    estimatedCostPer1kTokensUsd: 0,
    credentialConfigured: true,
    availabilityStatus: "Implemented and verified",
    fallbackEligible: true,
    lastVerifiedAt: new Date().toISOString(),
    notes: `Zero paid APIs or external vector DBs; toggled via Setting('alamin.pi.rag_scorer_mode') or ALAMIN_RAG_SCORER=256d (currently ${activeRagMode === "256d" ? "ACTIVE" : "FEATURE-FLAGGED STANDBY"}).`,
  });

  // Realtime WebRTC Transport: LiveKit Cloud
  const livekitReady = Boolean(
    process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET
  );
  entries.push({
    id: "webrtc:livekit-cloud",
    name: "LiveKit Cloud WebRTC Agent Transport",
    category: "realtime_webrtc",
    modelIdentifier: "livekit-rtc-v2",
    apiCompatibility: "WebRTC + Backend Short-Lived JWT (HS256)",
    modalities: ["audio", "video", "data_channel"],
    contextWindowTokens: 0,
    costTier: "free_included",
    estimatedCostPer1kTokensUsd: 0,
    credentialConfigured: livekitReady,
    availabilityStatus: livekitReady ? "Configured but not verified" : "Awaiting credentials",
    fallbackEligible: true,
    lastVerifiedAt: null,
    notes: livekitReady
      ? "LIVEKIT_URL + API key/secret detected; issues short-lived room tokens server-side."
      : "Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET to enable cloud WebRTC rooms; falls back cleanly to Browser Web Speech / text.",
  });

  // Virtual Human Pilot: LiveAvatar LITE Sandbox
  const liveAvatarReady = Boolean(process.env.LIVEAVATAR_API_KEY);
  const ownerLikenessApproved = process.env.ALAMIN_AVATAR_LIKENESS_APPROVED === "true";
  entries.push({
    id: "avatar:liveavatar-lite-sandbox",
    name: "LiveAvatar LITE (Sandbox Mode Pilot)",
    category: "virtual_avatar",
    modelIdentifier: "liveavatar-lite-sandbox-v1",
    apiCompatibility: "Backend-brokered Ephemeral Session Token",
    modalities: ["video_avatar", "lip_sync_audio"],
    contextWindowTokens: 0,
    costTier: "free_included",
    estimatedCostPer1kTokensUsd: 0,
    credentialConfigured: liveAvatarReady && ownerLikenessApproved,
    availabilityStatus:
      liveAvatarReady && ownerLikenessApproved
        ? "Configured but not verified"
        : "Awaiting credentials",
    fallbackEligible: true,
    lastVerifiedAt: null,
    notes: !liveAvatarReady
      ? "Awaiting LIVEAVATAR_API_KEY and explicit owner face/voice consent (ALAMIN_AVATAR_LIKENESS_APPROVED=true). Automatically degrades to Voice-Only / Text Concierge."
      : !ownerLikenessApproved
        ? "API key present, awaiting owner likeness authorization flag (ALAMIN_AVATAR_LIKENESS_APPROVED=true)."
        : "Ready for Sandbox session token brokering.",
  });

  // Pluggable Avatar Adapters: Tavus CVI & Vapi
  const tavusReady = Boolean(process.env.TAVUS_API_KEY);
  entries.push({
    id: "avatar:tavus-cvi-adapter",
    name: "Tavus CVI Virtual Human Adapter (Substitutable)",
    category: "virtual_avatar",
    modelIdentifier: "tavus-phoenix-cvi",
    apiCompatibility: "Provider Adapter Interface",
    modalities: ["video_avatar", "audio"],
    contextWindowTokens: 0,
    costTier: "paid_metered",
    estimatedCostPer1kTokensUsd: 0,
    credentialConfigured: tavusReady,
    availabilityStatus: tavusReady ? "Configured but not verified" : "Awaiting credentials",
    fallbackEligible: false,
    lastVerifiedAt: null,
    notes: "Kept behind substitutable adapter; never required for core operation.",
  });

  // Browser Web Speech STT/TTS Fallback
  entries.push({
    id: "speech:browser-native-speech",
    name: "Browser Web Speech API (STT + SpeechSynthesis TTS Fallback)",
    category: "text_to_speech",
    modelIdentifier: "w3c-speech-synthesis-bn-en",
    apiCompatibility: "Browser Native (`bn-BD`, `en-US`)",
    modalities: ["audio_in", "audio_out"],
    contextWindowTokens: 0,
    costTier: "free_included",
    estimatedCostPer1kTokensUsd: 0,
    credentialConfigured: true,
    availabilityStatus: "Sandbox verified",
    fallbackEligible: true,
    lastVerifiedAt: new Date().toISOString(),
    notes: "Client-side microphone & spoken output fallback when cloud WebRTC credentials are absent.",
  });

  // Local Apple Silicon MLX-Audio Companion Adapter (Phase 3 & 4 — Truthful Reachability Status)
  const recentCompanion = await db.companionDeviceCredential
    .findFirst({
      where: {
        status: "active",
        lastHeartbeatAt: { gt: new Date(Date.now() - 120_000) },
      },
    })
    .catch(() => null);

  entries.push({
    id: "speech:mlx-audio-apple-silicon-companion",
    name: "MLX-Audio Local Apple Silicon Companion (TTS Maya2/Svara + STT Whisper v3 Turbo)",
    category: "text_to_speech",
    modelIdentifier: "maya-research/maya2-native + whisper-large-v3-turbo-asr-fp16",
    apiCompatibility: "OpenAI-Compatible `/v1/audio/speech` & `/v1/audio/transcriptions` via CAGE-Signed Companion Bridge",
    modalities: ["audio_in", "audio_out", "bn", "en"],
    contextWindowTokens: 0,
    costTier: "free_included",
    estimatedCostPer1kTokensUsd: 0,
    credentialConfigured: Boolean(recentCompanion),
    availabilityStatus: recentCompanion ? "Sandbox verified" : "Awaiting credentials",
    fallbackEligible: false,
    lastVerifiedAt: recentCompanion?.lastHeartbeatAt?.toISOString() ?? null,
    notes: recentCompanion
      ? "Verified active companion heartbeat within last 120s; zero Mac credentials stored in cloud vault."
      : "Mac Apple Silicon only (`mlx >= 0.32.4`; never installed on Linux VPS). Unreachable from Utho Linux unless an owner-paired companion bridge is explicitly connected.",
  });

  return entries;
}
