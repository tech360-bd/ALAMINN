/**
 * Token-level streaming for the platform AI router.
 *
 * Used by the OpenAI-compatible gateway when a client asks for `stream: true`.
 * It talks to the same configured, DNS-pinned OpenAI-compatible providers as
 * `runFreeAiRouter`, but forwards each upstream delta as it arrives.
 *
 * Guarantees:
 *  - Failover happens only before the first visible token. After output has
 *    started, switching providers would splice two different answers, so an
 *    upstream failure is reported in-band as a stream error instead.
 *  - `<think>…</think>` reasoning is never forwarded. An unfinished tag at the
 *    end of the buffer is held back until it can be classified.
 *  - The phrase guardrails applied to buffered answers (`applySafetyGuardrails`)
 *    are applied to the streamed text through a hold-back window, so a
 *    forbidden phrase is rewritten rather than streamed unchanged. A phrase
 *    longer than the window (400 chars) would not be matched; the guardrail
 *    rules in `FORBIDDEN_PHRASES` are all far shorter.
 *  - Caller cancellation tears down the upstream connection.
 */

import { pinnedConfiguredStream, type PinnedStreamResponse } from "@/lib/security/ssrf";
import { resolveSiteUrl } from "@/lib/site-url";
import { applySafetyGuardrails } from "@/lib/whatsapp/agent";
import {
  DEFAULT_FALLBACK_ORDER,
  normalizeOpenAiBaseUrl,
  resolveAllProviderConfigs,
  type FreeProviderId,
  type ResolvedProviderConfig,
} from "./free-providers";
import {
  isProviderInCooldown,
  markProviderRateLimited,
  normalizeUpstreamUsage,
  type UpstreamTokenUsage,
} from "./free-router";
import {
  cerebrasSdkErrorStatus,
  createCerebrasClient,
  createCerebrasStreamCompletion,
} from "./cerebras-sdk";
import { quotaGate, quotaRecord } from "@/lib/ai/quota-ledger-db";

/** Providers whose upstream is not a plain OpenAI-compatible SSE stream. */
const NON_STREAMABLE: ReadonlySet<FreeProviderId> = new Set<FreeProviderId>(["zai", "local-grounded", "pollinations"]);

/**
 * Visible text held back so a guardrail phrase is never split across two chunks.
 * Phrase rules are far shorter than this. The cost is roughly this many
 * characters of added latency before the first visible text.
 */
export const STREAM_GUARDRAIL_WINDOW = 160;

const STREAM_HEADER_TIMEOUT_MS = 20_000;
const MAX_ERROR_BODY_BYTES = 4096;

export interface FreeRouterStreamOptions {
  systemPrompt?: string;
  messages: Array<{ role: "user" | "assistant" | "system"; content: string }>;
  preferredProvider?: FreeProviderId | "auto";
  preferredModel?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface StreamDone {
  type: "done";
  providerUsed: FreeProviderId;
  providerName: string;
  modelUsed: string;
  /** Upstream token usage when the provider streams it; otherwise undefined. */
  usage?: UpstreamTokenUsage;
  fallbackTrail: Array<{ provider: FreeProviderId; status: "skipped" | "failed" | "ok" | "cooldown"; detail?: string }>;
}

export type StreamEvent = { type: "delta"; content: string } | StreamDone;

/** Error type for failures that happen before any output was produced. */
export class StreamSetupError extends Error {
  constructor(message: string, readonly fallbackTrail: StreamDone["fallbackTrail"]) {
    super(message);
    this.name = "StreamSetupError";
  }
}

/**
 * Visible answer text for the stream so far. Completed `<think>` blocks are
 * removed, and an unclosed `<think>` hides everything after it until its
 * closing tag arrives. While streaming (`final` false) a trailing partial tag
 * such as "<th" is held back, because it may still become "<think>". The final
 * flush passes `final` true so nothing is withheld.
 */
export function visibleStreamText(raw: string, final = false): string {
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const open = text.search(/<think>/i);
  if (open !== -1) text = text.slice(0, open);
  if (!final) {
    const partial = text.match(/<\/?[a-z]{0,6}$/i);
    if (partial?.index !== undefined) text = text.slice(0, partial.index);
  }
  return text;
}

/** Buffers visible text and releases it only once it is outside the guardrail window. */
export class GuardrailHoldback {
  private pending = "";

  push(text: string): string {
    this.pending += text;
    if (this.pending.length <= STREAM_GUARDRAIL_WINDOW) return "";
    // Release everything before the last window. Prefer a whitespace boundary;
    // a guardrail phrase always contains whitespace, so a cut inside a run of
    // non-space text cannot split one.
    const limit = this.pending.length - STREAM_GUARDRAIL_WINDOW;
    let cut = this.pending.lastIndexOf(" ", limit);
    if (cut <= 0) cut = limit;
    const release = this.pending.slice(0, cut);
    this.pending = this.pending.slice(cut);
    return applySafetyGuardrails(release);
  }

  flush(): string {
    const rest = this.pending;
    this.pending = "";
    return applySafetyGuardrails(rest);
  }
}

function buildHeaders(cfg: ResolvedProviderConfig): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  if (cfg.spec.id === "openrouter") {
    headers["HTTP-Referer"] = resolveSiteUrl();
    headers["X-Title"] = "Alaminn Command Center AI Agent";
  }
  return headers;
}

function selectStreamModel(cfg: ResolvedProviderConfig, requested: string | undefined): string {
  if (requested?.trim()) return requested.trim();
  if (cfg.customModel?.trim()) return cfg.customModel.trim();
  return cfg.spec.models.flagship;
}

async function readBounded(stream: AsyncIterable<Buffer>, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes) break;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

interface UpstreamDelta {
  content?: string;
  usage?: UpstreamTokenUsage;
  done?: boolean;
}

/** Parse one complete SSE `data:` payload from an OpenAI-compatible stream. */
export function parseStreamPayload(payload: string): UpstreamDelta {
  const trimmed = payload.trim();
  if (trimmed === "[DONE]") return { done: true };
  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    return {};
  }
  if (!json || typeof json !== "object") return {};
  const obj = json as { choices?: Array<{ delta?: { content?: unknown } }>; usage?: unknown };
  const content = obj.choices?.[0]?.delta?.content;
  return {
    content: typeof content === "string" ? content : undefined,
    usage: normalizeUpstreamUsage(obj.usage),
  };
}

/** Streams one provider's answer. Throws StreamSetupError before any output if the provider cannot be used. */
async function* streamFromProvider(
  cfg: ResolvedProviderConfig,
  messages: FreeRouterStreamOptions["messages"],
  opts: FreeRouterStreamOptions,
  model: string,
): AsyncGenerator<StreamEvent, void, void> {
  const url = `${normalizeOpenAiBaseUrl(cfg.baseUrl)}/chat/completions`;
  const payload: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: opts.systemPrompt || messages.find((m) => m.role === "system")?.content || "" },
      ...messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content })),
    ],
    temperature: opts.temperature ?? 0.35,
    max_tokens: opts.maxTokens ?? 1400,
    stream: true,
  };

  let response: PinnedStreamResponse;
  if (cfg.spec.id === "cerebras") {
    try {
      const client = createCerebrasClient(cfg, {
        stream: true,
        timeoutMs: STREAM_HEADER_TIMEOUT_MS,
      });
      const sdkStream = await createCerebrasStreamCompletion(client, payload, {
        signal: opts.signal,
        timeoutMs: STREAM_HEADER_TIMEOUT_MS,
      });
      // Feed SDK-parsed chunks through the same SSE delta consumer used by the
      // other providers. This preserves guardrails, cancellation and usage.
      response = {
        status: 200,
        headers: {},
        contentType: "text/event-stream",
        body: (async function* (): AsyncGenerator<Buffer> {
          if (opts.signal?.aborted) throw new Error("AI request cancelled");
          for await (const chunk of sdkStream) {
            if (opts.signal?.aborted) throw new Error("AI request cancelled");
            const serialized = JSON.stringify(chunk);
            if (serialized) yield Buffer.from(`data: ${serialized}\n\n`);
          }
          if (opts.signal?.aborted) throw new Error("AI request cancelled");
          yield Buffer.from("data: [DONE]\n\n");
        })(),
        cancel: () => sdkStream.controller.abort(),
        finalUrl: url,
      };
    } catch (error) {
      if (cerebrasSdkErrorStatus(error) === 429) markProviderRateLimited(cfg.spec.id);
      if (opts.signal?.aborted) throw error;
      throw new StreamSetupError(error instanceof Error ? error.message : String(error), []);
    }
  } else {
    response = await pinnedConfiguredStream(url, {
      method: "POST",
      headers: buildHeaders(cfg),
      body: JSON.stringify(payload),
      signal: opts.signal,
      timeoutMs: STREAM_HEADER_TIMEOUT_MS,
      allowLocalInProd: cfg.spec.id === "ollama",
    });
  }

  if (response.status < 200 || response.status >= 300) {
    if (response.status === 429) markProviderRateLimited(cfg.spec.id);
    const body = await readBounded(response.body, MAX_ERROR_BODY_BYTES);
    response.cancel();
    throw new StreamSetupError(`HTTP ${response.status}: ${body.slice(0, 180)}`, []);
  }
  if (!(response.contentType || "").toLowerCase().includes("text/event-stream")) {
    response.cancel();
    throw new StreamSetupError("Provider did not return an event stream.", []);
  }

  // Abort tears the upstream read down immediately, instead of waiting for the next byte.
  const onAbort = () => response.cancel();
  if (opts.signal?.aborted) onAbort();
  else opts.signal?.addEventListener("abort", onAbort, { once: true });

  const decoder = new TextDecoder("utf-8");
  let lineBuffer = "";
  let rawVisible = "";
  let emittedVisible = 0;
  const holdback = new GuardrailHoldback();
  let usage: UpstreamTokenUsage | undefined;
  let finished = false;
  let sentAnything = false;

  const emitVisible = function* (final = false): Generator<StreamEvent, void, void> {
    const visible = visibleStreamText(rawVisible, final);
    if (visible.length > emittedVisible) {
      const released = holdback.push(visible.slice(emittedVisible));
      emittedVisible = visible.length;
      if (released) {
        sentAnything = true;
        yield { type: "delta", content: released };
      }
    }
  };

  try {
    for await (const chunk of response.body) {
      if (opts.signal?.aborted) throw new Error("AI request cancelled");
      lineBuffer += decoder.decode(chunk as Buffer, { stream: true });
      let newline = lineBuffer.indexOf("\n");
      while (newline !== -1) {
        const line = lineBuffer.slice(0, newline).replace(/\r$/, "");
        lineBuffer = lineBuffer.slice(newline + 1);
        newline = lineBuffer.indexOf("\n");
        if (!line.startsWith("data:")) continue;
        const parsed = parseStreamPayload(line.slice(5));
        if (parsed.done) {
          finished = true;
          break;
        }
        if (parsed.usage) usage = parsed.usage;
        if (parsed.content) {
          rawVisible += parsed.content;
          yield* emitVisible();
        }
      }
      if (finished) break;
    }
  } catch (error) {
    if (cerebrasSdkErrorStatus(error) === 429) markProviderRateLimited(cfg.spec.id);
    response.cancel();
    opts.signal?.removeEventListener("abort", onAbort);
    if (sentAnything) throw error;
    throw new StreamSetupError(error instanceof Error ? error.message : String(error), []);
  }
  response.cancel();
  opts.signal?.removeEventListener("abort", onAbort);

  yield* emitVisible(true);
  const tail = holdback.flush();
  if (tail) {
    sentAnything = true;
    yield { type: "delta", content: tail };
  }
  if (!sentAnything) {
    throw new StreamSetupError("Provider stream ended without content.", []);
  }
  yield {
    type: "done",
    providerUsed: cfg.spec.id,
    providerName: cfg.spec.name,
    modelUsed: model,
    usage,
    fallbackTrail: [],
  };
}

/**
 * Stream a chat completion through the configured providers.
 * Yields `delta` events as tokens arrive and one final `done` event.
 */
export async function* streamFreeAiRouter(opts: FreeRouterStreamOptions): AsyncGenerator<StreamEvent, void, void> {
  if (opts.signal?.aborted) throw new Error("AI request cancelled");
  const { providers } = await resolveAllProviderConfigs();
  const byId = new Map(providers.map((p) => [p.spec.id, p]));
  const trail: StreamDone["fallbackTrail"] = [];

  const order: FreeProviderId[] = [];
  if (opts.preferredProvider && opts.preferredProvider !== "auto") order.push(opts.preferredProvider);
  for (const id of DEFAULT_FALLBACK_ORDER) if (!order.includes(id)) order.push(id);

  for (const id of order) {
    const cfg = byId.get(id);
    if (!cfg || !cfg.enabled || !cfg.configured || NON_STREAMABLE.has(id)) {
      trail.push({ provider: id, status: "skipped", detail: "not configured for streaming" });
      continue;
    }
    if (isProviderInCooldown(id)) {
      trail.push({ provider: id, status: "cooldown", detail: "429 rate-limit cooldown" });
      continue;
    }
    // Owner-configured quota window: skip an exhausted provider so the loop moves on.
    const quota = await quotaGate(id);
    if (!quota.available && quota.blockedBy) {
      const b = quota.blockedBy;
      trail.push({ provider: id, status: "skipped", detail: `Quota ${b.window}/${b.unit} exhausted (${b.used}/${b.limit}); reopens ${new Date(b.reopensAt).toISOString()}` });
      continue;
    }
    const model = selectStreamModel(cfg, id === opts.preferredProvider ? opts.preferredModel : undefined);
    let quotaRecorded = false;
    const recordCompletedCall = async (event: StreamEvent) => {
      if (event.type !== "done" || quotaRecorded) return;
      quotaRecorded = true;
      await quotaRecord(id, { requests: 1, tokens: event.usage?.totalTokens });
    };
    try {
      const inner = streamFromProvider(cfg, opts.messages, opts, model);
      // Pull the first event before reporting success, so a provider that fails
      // immediately is skipped without the caller ever seeing a partial answer.
      const first = await inner.next();
      if (first.done) continue;
      if (first.value.type === "done") await recordCompletedCall(first.value);
      yield first.value.type === "done" ? { ...first.value, fallbackTrail: [...trail, { provider: id, status: "ok" }] } : first.value;
      for (;;) {
        const next = await inner.next();
        if (next.done) return;
        if (next.value.type === "done") {
          await recordCompletedCall(next.value);
          yield { ...next.value, fallbackTrail: [...trail, { provider: id, status: "ok" }] };
        } else {
          yield next.value;
        }
      }
    } catch (error) {
      if (error instanceof StreamSetupError) {
        trail.push({ provider: id, status: "failed", detail: error.message.slice(0, 180) });
        if (opts.signal?.aborted) throw new Error("AI request cancelled");
        continue;
      }
      // Output had already started: the answer cannot be switched to another provider.
      throw error;
    }
  }

  throw new StreamSetupError("No streaming-capable AI provider is available.", trail);
}
