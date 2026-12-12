/**
 * Model provider registry for the Grid.
 *
 * This module does not talk to providers itself. It reads the existing
 * `free-providers` configuration — nineteen adapters, already used in production
 * by the chat surface — and answers one question for the console: *what is
 * actually configured right now, and what is only aspiration?*
 *
 * The distinction the directive cares about is between a provider that exists in
 * a list and a provider that can serve a request. `configured` here means: the
 * adapter is enabled AND it holds a credential (or an endpoint, for local
 * models). That is a necessary condition, not a sufficient one — a configured
 * provider can still be down, rate-limited or wrong. Only a real connection test
 * writes an observation, and only observations produce health.
 *
 * No key ever leaves this module. `describeProviders` returns a masked hint and
 * the name of the environment variable, never the value.
 */

import {
  FREE_AI_PROVIDERS,
  resolveAllProviderConfigs,
  type FreeProviderId,
  type ResolvedProviderConfig,
} from "@/lib/ai/free-providers";

export type ProviderHealthStatus =
  | "configured"
  | "reachable"
  | "unauthenticated"
  | "rate_limited"
  | "error"
  | "timeout";

export type ProviderView = {
  id: string;
  name: string;
  category: string;
  /** Does the adapter hold a usable credential or endpoint? */
  configured: boolean;
  /** Where the credential came from. Never the credential. */
  keySource: "db" | "env" | "none";
  /** Masked hint for an operator to recognise *which* key is loaded. */
  keyHint: string | null;
  /** Which environment variables this adapter reads. Names only. */
  envKeyNames: string[];
  defaultBaseUrl: string;
  /** Capability flags, so the matrix can map a capability to a provider. */
  supportsToolCalling: boolean;
  supportsEmbeddings: boolean;
  supportsImageGen: boolean;
  supportsStt: boolean;
  supportsTts: boolean;
  models: { fast: string; flagship: string; reasoning: string };
  rateLimitNote: string;
  /** Latest recorded observation, if any. Null means never tested. */
  lastCheck: {
    status: string;
    checkedAt: Date;
    latencyMs: number | null;
    detail: string | null;
  } | null;
  /**
   * Derived health for display. `UNCONFIGURED` is not one of the stored
   * statuses: it is what we say when there is nothing to check.
   */
  health: ProviderHealthStatus | "UNCONFIGURED" | "NOT_TESTED";
};

/**
 * Mask a secret for display.
 *
 * Deliberately aggressive: four characters of a long key is enough for an
 * operator to tell two keys apart and not enough to reconstruct one. Short
 * strings are masked entirely because a four-character preview of a ten-character
 * secret is most of the secret.
 */
export function maskKey(secret: string): string | null {
  if (!secret) return null;
  if (secret.length <= 16) return "••••••••";
  return `${secret.slice(0, 4)}••••••••${secret.slice(-2)}`;
}

function viewOf(config: ResolvedProviderConfig, lastCheck: ProviderView["lastCheck"]): ProviderView {
  const spec = config.spec;
  return {
    id: spec.id,
    name: spec.name,
    category: spec.category,
    configured: config.configured && config.enabled,
    keySource: config.keySource,
    keyHint: maskKey(config.apiKey),
    envKeyNames: spec.envKeyNames,
    defaultBaseUrl: spec.defaultBaseUrl,
    supportsToolCalling: spec.supportsToolCalling,
    supportsEmbeddings: spec.supportsEmbeddings,
    supportsImageGen: spec.supportsImageGen ?? false,
    supportsStt: spec.supportsStt ?? false,
    supportsTts: spec.supportsTts ?? false,
    models: { fast: spec.models.fast, flagship: spec.models.flagship, reasoning: spec.models.reasoning },
    rateLimitNote: spec.rateLimitNote,
    lastCheck,
    health: deriveProviderHealth(config, lastCheck),
  };
}

export function deriveProviderHealth(
  config: { configured: boolean; enabled: boolean },
  lastCheck: { status: string } | null,
): ProviderView["health"] {
  if (!config.enabled || !config.configured) return "UNCONFIGURED";
  if (!lastCheck) return "NOT_TESTED";
  const known: ProviderHealthStatus[] = [
    "configured",
    "reachable",
    "unauthenticated",
    "rate_limited",
    "error",
    "timeout",
  ];
  return (known as readonly string[]).includes(lastCheck.status)
    ? (lastCheck.status as ProviderHealthStatus)
    : "error";
}

/**
 * Read every provider, with its latest health observation.
 *
 * The caller supplies the observations because this module has no database
 * dependency — that keeps it unit-testable without Prisma and keeps the query
 * where the caller can scope it.
 */
export async function describeProviders(
  latestChecks: Map<string, ProviderView["lastCheck"]> = new Map(),
): Promise<ProviderView[]> {
  const { providers } = await resolveAllProviderConfigs();
  return providers.map((config) => viewOf(config, latestChecks.get(config.spec.id) ?? null));
}

/** The static adapter list, for seeding the capability matrix. */
export function allProviderIds(): FreeProviderId[] {
  return FREE_AI_PROVIDERS.map((p) => p.id);
}

export type CapabilityProviderMapping = {
  /** Stable capability key. */
  key: string;
  /** Which provider ids can serve it, in preference order. */
  providerIds: FreeProviderId[];
  /** Adapter flag that must be true for the provider to serve it. */
  requires:
    | "chat"
    | "supportsToolCalling"
    | "supportsEmbeddings"
    | "supportsImageGen"
    | "supportsStt"
    | "supportsTts";
};

/**
 * Which provider serves which capability.
 *
 * Written out rather than inferred, because an inference bug here would surface
 * as a capability silently claiming availability from an adapter that cannot
 * serve it. A missing key means "no provider offers this" — which is a truthful
 * answer, and the reason several capabilities are legitimately NOT_CONFIGURED.
 */
export const CAPABILITY_PROVIDER_MAP: readonly CapabilityProviderMapping[] = [
  { key: "text-generation", providerIds: ["groq", "gemini", "cerebras", "mistral", "openrouter", "ollama"], requires: "chat" },
  { key: "tool-calling", providerIds: ["groq", "gemini", "mistral", "openrouter", "ollama"], requires: "supportsToolCalling" },
  { key: "embeddings", providerIds: ["gemini", "mistral", "cloudflare", "ollama"], requires: "supportsEmbeddings" },
  { key: "speech-to-text", providerIds: ["groq", "cloudflare"], requires: "supportsStt" },
  { key: "image-generation", providerIds: ["pollinations"], requires: "supportsImageGen" },
  // No adapter in the current set performs these. Listed so the matrix shows them
  // as NOT_CONFIGURED rather than omitting them and implying they do not exist.
  { key: "image-understanding", providerIds: [], requires: "chat" },
  { key: "document-understanding", providerIds: [], requires: "chat" },
  { key: "video-analysis", providerIds: [], requires: "chat" },
  { key: "speech-generation", providerIds: [], requires: "supportsTts" },
  { key: "browser-research", providerIds: [], requires: "supportsToolCalling" },
];

/** Find the live provider for a capability, given the current config. */
export function resolveCapabilityProvider(
  capabilityKey: string,
  providers: readonly ProviderView[],
): ProviderView | null {
  const mapping = CAPABILITY_PROVIDER_MAP.find((m) => m.key === capabilityKey);
  if (!mapping) return null;

  for (const id of mapping.providerIds) {
    const provider = providers.find((p) => p.id === id);
    if (!provider || !provider.configured) continue;
    if (mapping.requires === "chat" || provider[mapping.requires]) return provider;
  }
  return null;
}
