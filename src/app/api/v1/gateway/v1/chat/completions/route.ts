import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { verifyEcosystemRequest, logEcosystemUsage, type EcosystemCredential } from "@/lib/ecosystem/gateway";
import { runFreeAiRouter } from "@/lib/ai/free-router";
import { streamFreeAiRouter, StreamSetupError, type StreamEvent } from "@/lib/ai/free-router-stream";
import { readBoundedBytes } from "@/lib/http/bounded-body";
import { serverErrorId } from "@/lib/http/safe-error";
import type { ApiKeyScope } from "@/lib/api-platform/keys";
import { isEmergencyStopActive } from "@/lib/personal-intelligence/crypto-envelope";
import {
  buildChatCompletion,
  buildStreamErrorFrame,
  buildStreamFrame,
  gatewayErrorBody,
  normalizeChatCompletionRequest,
  type GatewayError,
  type NormalizedChatRequest,
} from "@/lib/api-platform/openai-gateway";

export const dynamic = "force-dynamic";

const ROUTE = "/api/v1/gateway/v1/chat/completions";
const MAX_BODY_BYTES = 256 * 1024;

/**
 * POST /api/v1/gateway/v1/chat/completions — OpenAI-compatible chat completions.
 * Auth: `Authorization: Bearer <ALAMINN API key>` with scope `chat:invoke`.
 * Routing: the platform AI router. Non-streaming requests use `runFreeAiRouter`
 * (cache scoped per API key); streaming requests use `streamFreeAiRouter`,
 * which forwards provider tokens as they arrive.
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
  const stop = await isEmergencyStopActive();
  if (stop.halted) {
    return fail({ status: 423, code: "emergency_stop_active", message: "Emergency Execution Stop is active." });
  }
  const cacheScope = { userId: `apikey:${credential?.id ?? "anon"}`, role: "api-client" };

  if (request.stream) {
    return await streamCompletion(req, request, headers, credential, started);
  }

  try {
    const result = await runFreeAiRouter({
      systemPrompt: request.systemPrompt,
      messages: request.messages,
      preferredProvider: request.routing.mode === "pinned" ? request.routing.provider : "auto",
      preferredModel: request.routing.mode === "pinned" ? request.routing.model : undefined,
      temperature: request.temperature,
      maxTokens: request.maxTokens,
      signal: req.signal,
      cacheScope,
    });

    // The router answers with its local grounded engine when no upstream model
    // is configured. A public API must not present that as a model completion.
    if (result.providerUsed === "local-grounded" || !result.content?.trim()) {
      return fail({ status: 503, code: "upstream_unavailable", message: "No upstream model provider is currently available." });
    }

    await logEcosystemUsage(credential, ROUTE, "POST", 200, Date.now() - started);
    // Cached answers did not consume upstream tokens on this request, so their usage is not reported.
    const usage = result.cached ? undefined : result.usage;
    return NextResponse.json(
      buildChatCompletion(
        { content: result.content, providerUsed: result.providerUsed, modelUsed: result.modelUsed, usage },
        request.requestedModel,
      ),
      { status: 200, headers },
    );
  } catch (error) {
    if (req.signal.aborted) {
      await logEcosystemUsage(credential, ROUTE, "POST", 499, Date.now() - started);
      return new NextResponse(null, { status: 499, headers });
    }
    const errorId = serverErrorId(error, "v1/gateway/chat/completions");
    return fail({ status: 502, code: "upstream_unavailable", message: `Upstream provider failed (reference ${errorId}).` });
  }
}

/**
 * Token-level SSE. The first upstream event is read before the response is
 * committed, so a provider that cannot start is reported with a normal HTTP
 * error. After that, every upstream delta is forwarded immediately; a failure
 * mid-answer is sent as an in-band error frame.
 */
async function streamCompletion(
  req: NextRequest,
  request: NormalizedChatRequest,
  headers: Record<string, string>,
  credential: EcosystemCredential | null,
  started: number,
) {
  const created = Math.floor(Date.now() / 1000);
  const id = `chatcmpl-${randomUUID()}`;
  const iterator = streamFreeAiRouter({
    systemPrompt: request.systemPrompt,
    messages: request.messages,
    preferredProvider: request.routing.mode === "pinned" ? request.routing.provider : "auto",
    preferredModel: request.routing.mode === "pinned" ? request.routing.model : undefined,
    temperature: request.temperature,
    maxTokens: request.maxTokens,
    signal: req.signal,
  })[Symbol.asyncIterator]();

  const setupFailure = async (error: unknown): Promise<Response> => {
    if (req.signal.aborted) {
      await logEcosystemUsage(credential, ROUTE, "POST", 499, Date.now() - started);
      return new NextResponse(null, { status: 499, headers });
    }
    if (error instanceof StreamSetupError) {
      return (await fail503(error.message)) as Response;
    }
    const errorId = serverErrorId(error, "v1/gateway/chat/completions/stream");
    await logEcosystemUsage(credential, ROUTE, "POST", 502, Date.now() - started);
    return NextResponse.json(
      gatewayErrorBody({ status: 502, code: "upstream_unavailable", message: `Upstream provider failed (reference ${errorId}).` }),
      { status: 502, headers },
    );
  };

  const fail503 = async (_detail: string) => {
    // The detail stays server-side; the client gets a generic message.
    await logEcosystemUsage(credential, ROUTE, "POST", 503, Date.now() - started);
    return NextResponse.json(
      gatewayErrorBody({ status: 503, code: "upstream_unavailable", message: "No upstream model provider is currently available." }),
      { status: 503, headers },
    );
  };

  let first: IteratorResult<StreamEvent>;
  try {
    first = await iterator.next();
  } catch (error) {
    await iterator.return?.(undefined);
    return setupFailure(error);
  }
  if (first.done) {
    return (await fail503("empty stream")) as Response;
  }

  const encoder = new TextEncoder();
  let pending: IteratorResult<StreamEvent> | null = first;
  let finished = false;

  // `pending` holds the first event, which was read before the response was committed.
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const step = pending ?? (await iterator.next());
        pending = null;
        if (step.done) {
          controller.close();
          finished = true;
          return;
        }
        const event = step.value;
        if (event.type === "delta") {
          controller.enqueue(
            encoder.encode(
              buildStreamFrame({ id, created, model: request.requestedModel, delta: contentDelta(event.content), finishReason: null }),
            ),
          );
          return;
        }
        controller.enqueue(
          encoder.encode(
            buildStreamFrame({
              id,
              created,
              model: request.requestedModel,
              delta: {},
              finishReason: "stop",
              usage: event.usage,
              xAlamin: { provider: event.providerUsed, model: event.modelUsed },
            }),
          ),
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        finished = true;
        await logEcosystemUsage(credential, ROUTE, "POST", 200, Date.now() - started);
        controller.close();
      } catch (error) {
        finished = true;
        if (req.signal.aborted) {
          await logEcosystemUsage(credential, ROUTE, "POST", 499, Date.now() - started);
          controller.close();
          return;
        }
        const errorId = serverErrorId(error, "v1/gateway/chat/completions/stream");
        controller.enqueue(
          encoder.encode(
            buildStreamErrorFrame({ status: 502, code: "upstream_unavailable", message: `Upstream provider failed mid-response (reference ${errorId}).` }),
          ),
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        await logEcosystemUsage(credential, ROUTE, "POST", 502, Date.now() - started);
        controller.close();
      }
    },
    async cancel() {
      // Client went away: stop the upstream read so the provider connection closes.
      if (!finished) await iterator.return?.(undefined);
    },
  });

  return new NextResponse(body, {
    status: 200,
    headers: { ...headers, "content-type": "text/event-stream; charset=utf-8", "x-accel-buffering": "no" },
  });
}

/** Delta for a content chunk. The role is sent once, in the first chunk. */
function contentDelta(content: string): Record<string, unknown> {
  return { content };
}

export async function GET() {
  return NextResponse.json(gatewayErrorBody({ status: 405, code: "invalid_request", message: "Use POST for chat completions." }), { status: 405 });
}
