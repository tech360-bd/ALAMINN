import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { verifyEcosystemRequest, logEcosystemUsage } from "@/lib/ecosystem/gateway";
import { runFreeAiRouter } from "@/lib/ai/free-router";
import { readBoundedBytes } from "@/lib/http/bounded-body";
import { serverErrorId } from "@/lib/http/safe-error";
import type { ApiKeyScope } from "@/lib/api-platform/keys";
import {
  buildChatCompletion,
  buildChatCompletionSse,
  gatewayErrorBody,
  normalizeChatCompletionRequest,
  type GatewayError,
} from "@/lib/api-platform/openai-gateway";

export const dynamic = "force-dynamic";

const ROUTE = "/api/v1/gateway/v1/chat/completions";
const MAX_BODY_BYTES = 256 * 1024;

/**
 * POST /api/v1/gateway/v1/chat/completions — OpenAI-compatible chat completions.
 * Auth: `Authorization: Bearer <ALAMINN API key>` with scope `chat:invoke`.
 * Routing: the platform AI router (provider failover, caching disabled for
 * cross-key isolation via per-key cacheScope). No upstream key is exposed.
 */
export async function POST(req: NextRequest) {
  const started = Date.now();
  const requestId = `req_${randomUUID()}`;
  const headers = { "cache-control": "no-store", "x-request-id": requestId };

  const bounded = await readBoundedBytes(req, MAX_BODY_BYTES);
  if (!bounded.ok) {
    return NextResponse.json(gatewayErrorBody({ status: bounded.status, code: "request_too_large", message: "Request body is too large or unreadable." }), { status: bounded.status, headers });
  }
  let rawBody: string;
  try {
    rawBody = new TextDecoder("utf-8", { fatal: true }).decode(bounded.bytes);
  } catch {
    return NextResponse.json(gatewayErrorBody({ status: 400, code: "invalid_request", message: "Request body is not valid UTF-8." }), { status: 400, headers });
  }

  const guard = await verifyEcosystemRequest(req, rawBody, { scope: "chat:invoke" as ApiKeyScope, route: ROUTE });
  if (!guard.allowed) return guard.response;
  const credential = guard.credential ?? null;

  const fail = async (error: GatewayError) => {
    await logEcosystemUsage(credential, ROUTE, "POST", error.status, Date.now() - started);
    return NextResponse.json(gatewayErrorBody(error), { status: error.status, headers });
  };

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return fail({ status: 400, code: "invalid_request", message: "Request body is not valid JSON." });
  }

  const normalized = normalizeChatCompletionRequest(payload);
  if (!normalized.ok) return fail(normalized.error);
  const request = normalized.value;

  try {
    const result = await runFreeAiRouter({
      systemPrompt: request.systemPrompt,
      messages: request.messages,
      preferredProvider: request.routing.mode === "pinned" ? request.routing.provider : "auto",
      preferredModel: request.routing.mode === "pinned" ? request.routing.model : undefined,
      temperature: request.temperature,
      maxTokens: request.maxTokens,
      signal: req.signal,
      cacheScope: { userId: `apikey:${credential?.id ?? "anon"}`, role: "api-client" },
    });

    // The router answers with its local grounded engine when no upstream model
    // is configured. A public API must not present that as a model completion.
    if (result.providerUsed === "local-grounded" || !result.content?.trim()) {
      return fail({ status: 503, code: "upstream_unavailable", message: "No upstream model provider is currently available." });
    }

    await logEcosystemUsage(credential, ROUTE, "POST", 200, Date.now() - started);
    const completion = { content: result.content, providerUsed: result.providerUsed, modelUsed: result.modelUsed };
    if (request.stream) {
      return new NextResponse(buildChatCompletionSse(completion, request.requestedModel), {
        status: 200,
        headers: { ...headers, "content-type": "text/event-stream; charset=utf-8" },
      });
    }
    return NextResponse.json(buildChatCompletion(completion, request.requestedModel), { status: 200, headers });
  } catch (error) {
    if (req.signal.aborted) {
      await logEcosystemUsage(credential, ROUTE, "POST", 499, Date.now() - started);
      return new NextResponse(null, { status: 499, headers });
    }
    const errorId = serverErrorId(error, "v1/gateway/chat/completions");
    return fail({ status: 502, code: "upstream_unavailable", message: `Upstream provider failed (reference ${errorId}).` });
  }
}

export async function GET() {
  return NextResponse.json(gatewayErrorBody({ status: 405, code: "invalid_request", message: "Use POST for chat completions." }), { status: 405 });
}
