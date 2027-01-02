/**
 * OpenAI-compatible translation layer for the ALAMINN unified API gateway.
 *
 * This module is pure: it validates OpenAI-style chat requests, resolves the
 * requested model to an ALAMINN routing decision, and builds OpenAI-shaped
 * responses/errors. Routing itself is performed by the existing platform AI
 * router (`runFreeAiRouter`) — no second gateway or provider client exists.
 *
 * Honest limits (documented in docs/api/OPENAI-COMPATIBLE-GATEWAY.md):
 *  - Tool/function calling is rejected with a 400 (not yet bridged).
 *  - Only text content parts are accepted (no images/audio).
 *  - `stream: true` is served as SSE, but the upstream completion is buffered
 *    first, so this is a single-content-chunk stream, not token streaming.
 *  - Token usage is omitted because the router does not report token counts.
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { FREE_AI_PROVIDERS, FREE_PROVIDER_MAP, type FreeProviderId } from "@/lib/ai/free-providers";
import type { UpstreamTokenUsage } from "@/lib/ai/free-router";

export const GATEWAY_AUTO_MODEL = "alamin-ai";
export const GATEWAY_MAX_CONTENT_CHARS = 64_000;
export const GATEWAY_MAX_MESSAGES = 100;

const textPartSchema = z.object({
  type: z.literal("text"),
  text: z.string().max(GATEWAY_MAX_CONTENT_CHARS),
});

const messageSchema = z.object({
  role: z.enum(["system", "developer", "user", "assistant"]),
  content: z.union([
    z.string().max(GATEWAY_MAX_CONTENT_CHARS),
    z.array(z.unknown()).max(20),
  ]),
  name: z.string().max(200).optional(),
});

export const chatCompletionRequestSchema = z.object({
  model: z.string().trim().min(1).max(200).optional(),
  messages: z.array(messageSchema).min(1).max(GATEWAY_MAX_MESSAGES),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().min(1).max(4000).optional(),
  max_completion_tokens: z.number().int().min(1).max(4000).optional(),
  stream: z.boolean().optional(),
  n: z.number().int().optional(),
  user: z.string().max(200).optional(),
  tools: z.unknown().optional(),
  tool_choice: z.unknown().optional(),
  functions: z.unknown().optional(),
  response_format: z.unknown().optional(),
});

export type GatewayErrorCode =
  | "invalid_request"
  | "unsupported_feature"
  | "model_not_found"
  | "unsupported_content"
  | "request_too_large"
  | "upstream_unavailable"
  | "emergency_stop_active";

export interface GatewayError {
  status: number;
  code: GatewayErrorCode;
  message: string;
}

export interface NormalizedChatRequest {
  requestedModel: string;
  routing:
    | { mode: "auto" }
    | { mode: "pinned"; provider: FreeProviderId; model: string };
  systemPrompt?: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
  maxTokens?: number;
  stream: boolean;
}

/** Flatten OpenAI message content (string or text-part array) into plain text. */
export function flattenMessageContent(content: unknown): { ok: true; text: string } | { ok: false; error: GatewayError } {
  if (typeof content === "string") {
    return { ok: true, text: content };
  }
  if (!Array.isArray(content)) {
    return { ok: false, error: { status: 400, code: "invalid_request", message: "Message content must be a string or an array of text parts." } };
  }
  const parts: string[] = [];
  for (const part of content) {
    const parsed = textPartSchema.safeParse(part);
    if (!parsed.success) {
      return {
        ok: false,
        error: {
          status: 400,
          code: "unsupported_content",
          message: "Only text content parts are supported by this gateway.",
        },
      };
    }
    parts.push(parsed.data.text);
  }
  return { ok: true, text: parts.join("\n") };
}

/**
 * Resolve the OpenAI `model` field to an ALAMINN routing decision.
 *  - omitted, "alamin-ai" → automatic routing across configured providers.
 *  - "<providerId>/<modelId>" → pinned provider with fallback per platform policy.
 */
export function resolveGatewayModel(
  requested: string | undefined
): { ok: true; routing: NormalizedChatRequest["routing"]; requestedModel: string } | { ok: false; error: GatewayError } {
  const model = (requested ?? GATEWAY_AUTO_MODEL).trim();
  if (model === GATEWAY_AUTO_MODEL) {
    return { ok: true, routing: { mode: "auto" }, requestedModel: GATEWAY_AUTO_MODEL };
  }
  const slash = model.indexOf("/");
  if (slash > 0) {
    const providerId = model.slice(0, slash) as FreeProviderId;
    const modelId = model.slice(slash + 1);
    const spec = FREE_PROVIDER_MAP[providerId];
    if (spec && spec.models.all.includes(modelId)) {
      return { ok: true, routing: { mode: "pinned", provider: providerId, model: modelId }, requestedModel: model };
    }
  }
  return {
    ok: false,
    error: { status: 404, code: "model_not_found", message: `The model "${model}" does not exist or is not available through this gateway.` },
  };
}

/** Validate and normalize an OpenAI-compatible chat completion request body. */
export function normalizeChatCompletionRequest(
  body: unknown
): { ok: true; value: NormalizedChatRequest } | { ok: false; error: GatewayError } {
  const parsed = chatCompletionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      error: { status: 400, code: "invalid_request", message: parsed.error.issues[0]?.message || "Invalid chat completion request." },
    };
  }
  const req = parsed.data;

  if (req.tools !== undefined || req.functions !== undefined || req.tool_choice !== undefined) {
    return { ok: false, error: { status: 400, code: "unsupported_feature", message: "Tool and function calling are not yet supported by this gateway." } };
  }
  if (req.response_format !== undefined) {
    return { ok: false, error: { status: 400, code: "unsupported_feature", message: "response_format is not yet supported by this gateway." } };
  }
  if (req.n !== undefined && req.n !== 1) {
    return { ok: false, error: { status: 400, code: "unsupported_feature", message: "Only n=1 is supported." } };
  }

  const resolved = resolveGatewayModel(req.model);
  if (!resolved.ok) return resolved;

  const systemParts: string[] = [];
  const messages: Array<{ role: "user" | "assistant"; content: string }> = [];
  let total = 0;
  for (const message of req.messages) {
    const flat = flattenMessageContent(message.content);
    if (!flat.ok) return flat;
    total += flat.text.length;
    if (total > GATEWAY_MAX_CONTENT_CHARS * 2) {
      return { ok: false, error: { status: 413, code: "request_too_large", message: "Conversation content exceeds the gateway limit." } };
    }
    if (message.role === "system" || message.role === "developer") {
      systemParts.push(flat.text);
    } else {
      messages.push({ role: message.role, content: flat.text });
    }
  }
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return { ok: false, error: { status: 400, code: "invalid_request", message: "The last non-system message must have role \"user\"." } };
  }

  return {
    ok: true,
    value: {
      requestedModel: resolved.requestedModel,
      routing: resolved.routing,
      systemPrompt: systemParts.length ? systemParts.join("\n\n") : undefined,
      messages,
      temperature: req.temperature,
      maxTokens: req.max_completion_tokens ?? req.max_tokens,
      stream: req.stream === true,
    },
  };
}

/** OpenAI-shaped error envelope. */
export function gatewayErrorBody(error: GatewayError): { error: { message: string; type: string; code: string; param: null } } {
  return {
    error: {
      message: error.message,
      type: error.status >= 500 ? "server_error" : "invalid_request_error",
      code: error.code,
      param: null,
    },
  };
}

export interface RoutedCompletion {
  content: string;
  providerUsed: FreeProviderId;
  modelUsed: string;
  /** Upstream token counts; omitted from the response when the provider did not report them. */
  usage?: UpstreamTokenUsage;
}

/** OpenAI `usage` object from upstream counters. */
export function buildUsageObject(usage: UpstreamTokenUsage) {
  return {
    prompt_tokens: usage.promptTokens,
    completion_tokens: usage.completionTokens,
    total_tokens: usage.totalTokens,
  };
}

/** One OpenAI `chat.completion.chunk` frame, serialized as an SSE `data:` line. */
export function buildStreamFrame(input: {
  id: string;
  created: number;
  model: string;
  delta: Record<string, unknown>;
  finishReason: "stop" | null;
  usage?: UpstreamTokenUsage;
  xAlamin?: { provider: FreeProviderId; model: string };
}): string {
  const body: Record<string, unknown> = {
    id: input.id,
    object: "chat.completion.chunk",
    created: input.created,
    model: input.model,
    choices: [{ index: 0, delta: input.delta, finish_reason: input.finishReason }],
  };
  if (input.usage) body.usage = buildUsageObject(input.usage);
  if (input.xAlamin) body.x_alamin = input.xAlamin;
  return `data: ${JSON.stringify(body)}\n\n`;
}

/** In-band stream error (after output has started, the HTTP status can no longer change). */
export function buildStreamErrorFrame(error: GatewayError): string {
  return `data: ${JSON.stringify(gatewayErrorBody(error))}\n\n`;
}

/** Build an OpenAI `chat.completion` object. `model` is the ALAMINN-resolved "provider/model". */
export function buildChatCompletion(result: RoutedCompletion, requestedModel: string, created = Math.floor(Date.now() / 1000)) {
  const body = {
    id: `chatcmpl-${randomUUID()}`,
    object: "chat.completion" as const,
    created,
    model: requestedModel,
    choices: [
      {
        index: 0,
        message: { role: "assistant" as const, content: result.content },
        finish_reason: "stop" as const,
      },
    ],
    x_alamin: { provider: result.providerUsed, model: result.modelUsed },
  };
  return result.usage ? { ...body, usage: buildUsageObject(result.usage) } : body;
}

/**
 * Build SSE body for a completed (buffered) answer, in OpenAI chunk format.
 * The upstream answer is already complete, so it is emitted as one content chunk.
 */
export function buildChatCompletionSse(result: RoutedCompletion, requestedModel: string, created = Math.floor(Date.now() / 1000)): string {
  const id = `chatcmpl-${randomUUID()}`;
  const model = requestedModel;
  const frame = (delta: Record<string, unknown>, finish: "stop" | null) =>
    `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return (
    frame({ role: "assistant" }, null) +
    frame({ content: result.content }, null) +
    frame({}, "stop") +
    "data: [DONE]\n\n"
  );
}

/** Model catalogue for GET /models: auto model plus pinned models of configured providers only. */
export function buildModelList(configuredProviderIds: FreeProviderId[]) {
  const created = Math.floor(Date.now() / 1000);
  const data: Array<{ id: string; object: "model"; created: number; owned_by: string }> = [
    { id: GATEWAY_AUTO_MODEL, object: "model", created, owned_by: "alamin" },
  ];
  for (const spec of FREE_AI_PROVIDERS) {
    if (!configuredProviderIds.includes(spec.id)) continue;
    for (const modelId of spec.models.all) {
      data.push({ id: `${spec.id}/${modelId}`, object: "model", created, owned_by: spec.id });
    }
  }
  return { object: "list" as const, data };
}
