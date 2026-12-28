import Cerebras from "@cerebras/cerebras_cloud_sdk";
import {
  pinnedConfiguredRequest,
  pinnedConfiguredStream,
} from "@/lib/security/ssrf";
import { normalizeOpenAiBaseUrl } from "./free-providers";

/**
 * The SDK appends `/v1/chat/completions` itself. ALAMINN's provider setting
 * includes `/v1`, so remove that suffix before handing the base URL to the SDK.
 * The transport below also retains ALAMINN's exact endpoint for custom bases
 * whose path does not end in `/v1`.
 */
export function cerebrasSdkBaseUrl(baseUrl: string): string {
  const normalized = normalizeOpenAiBaseUrl(baseUrl);
  if (!normalized) throw new Error("Cerebras base URL is not configured.");
  const parsed = new URL(normalized);
  if (parsed.pathname.endsWith("/v1")) {
    parsed.pathname = parsed.pathname.slice(0, -3) || "/";
  }
  // The SDK has no environment-provided query support in this adapter. Never
  // let an ambient query string change the validated request destination.
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/+$/, "");
}

export interface CerebrasSdkClientConfig {
  apiKey: string;
  baseUrl: string;
}

export interface CerebrasSdkStream extends AsyncIterable<unknown> {
  controller: AbortController;
}

type SdkClientOptions = NonNullable<ConstructorParameters<typeof Cerebras>[0]>;
type SdkFetch = NonNullable<SdkClientOptions["fetch"]>;
type SdkRequestInit = Parameters<SdkFetch>[1];

const MAX_COMPLETION_RESPONSE_BYTES = 8 * 1024 * 1024;
const MAX_STREAM_ERROR_RESPONSE_BYTES = 4096;
const HOP_BY_HOP_HEADERS = [
  "connection",
  "content-length",
  "host",
  "keep-alive",
  "proxy-authorization",
  "proxy-connection",
  "transfer-encoding",
  "upgrade",
] as const;

function requestUrl(input: unknown): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  if (input && typeof input === "object" && "url" in input) {
    return String((input as { url: unknown }).url);
  }
  return String(input);
}

function requestBodyText(body: unknown): string | undefined {
  if (body === undefined || body === null) return undefined;
  if (typeof body === "string") return body;
  if (body instanceof ArrayBuffer) return Buffer.from(body).toString("utf8");
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(new Uint8Array(body.buffer, body.byteOffset, body.byteLength)).toString("utf8");
  }
  throw new Error("Cerebras SDK chat requests must have a JSON text body.");
}

function responseHeaders(headers: Record<string, unknown>): Headers {
  const result = new Headers();
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    result.set(name, Array.isArray(value) ? value.join(", ") : String(value));
  }
  return result;
}

function sdkResponse(
  status: number,
  headers: Record<string, unknown>,
  body: BodyInit | null,
): Awaited<ReturnType<SdkFetch>> {
  // Response rejects a body for 204 responses. The pinned helpers have already
  // consumed or discarded the upstream body in that case.
  return new Response(status === 204 ? null : body, {
    status,
    headers: responseHeaders(headers),
  }) as unknown as Awaited<ReturnType<SdkFetch>>;
}

function requestHeaders(init: SdkRequestInit, apiKey: string, stream: boolean): Record<string, string> {
  const headers = new Headers(init?.headers as HeadersInit | undefined);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  // CEREBRAS_CUSTOM_HEADERS is read by the SDK constructor. Resolve auth here
  // as well as in ClientOptions so that ambient headers cannot replace it.
  headers.set("authorization", `Bearer ${apiKey}`);
  headers.set("content-type", "application/json");
  headers.set("accept", stream ? "text/event-stream" : "application/json, text/event-stream");

  const result: Record<string, string> = {};
  headers.forEach((value, name) => {
    result[name] = value;
  });
  for (const name of Object.keys(result)) {
    if (name.toLowerCase() === "authorization") delete result[name];
  }
  // Keep the conventional casing used by ALAMINN's existing provider tests and
  // by Node's HTTP client; there must be only one authorization value.
  result.Authorization = `Bearer ${apiKey}`;
  return result;
}

function endsWithCompleteSseEvent(chunk: Uint8Array): boolean {
  const length = chunk.length;
  if (length >= 2 && chunk[length - 2] === 10 && chunk[length - 1] === 10) return true;
  if (length >= 2 && chunk[length - 2] === 13 && chunk[length - 1] === 13) return true;
  return (
    length >= 4 &&
    chunk[length - 4] === 13 &&
    chunk[length - 3] === 10 &&
    chunk[length - 2] === 13 &&
    chunk[length - 1] === 10
  );
}

/**
 * Cerebras SDK 1.92.0's SSE chunk scanner misses a delimiter when it is the
 * final two bytes of a chunk, waiting for another chunk before emitting. Add
 * one harmless blank-line byte only at an already-complete SSE boundary. Do
 * not pad arbitrary network chunks: they may end inside JSON or a UTF-8 code
 * point, and changing those bytes would corrupt the completion.
 */
function padCompleteSseChunk(chunk: Uint8Array): Uint8Array {
  if (!endsWithCompleteSseEvent(chunk)) return new Uint8Array(chunk);
  const padded = new Uint8Array(chunk.length + 1);
  padded.set(chunk);
  padded[chunk.length] = 10;
  return padded;
}

async function boundedStreamErrorBody(
  body: AsyncIterable<Buffer>,
  cancel: () => void,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of body) {
      size += chunk.length;
      if (size > MAX_STREAM_ERROR_RESPONSE_BYTES) break;
      chunks.push(chunk);
    }
  } finally {
    cancel();
  }
  return new Uint8Array(Buffer.concat(chunks).subarray(0, MAX_STREAM_ERROR_RESPONSE_BYTES));
}

function readableFromAsyncIterable(
  body: AsyncIterable<Buffer>,
  cancel: () => void,
): ReadableStream<Uint8Array> {
  const iterator = body[Symbol.asyncIterator]();
  const decoder = new TextDecoder("utf-8");
  const encoder = new TextEncoder();
  let cancelled = false;
  // A separate producer is important here. If `pull` awaits the next upstream
  // chunk, the SDK's async iterator can read ahead and wait for token N+1
  // before it has a chance to emit token N. Demand is therefore tracked
  // separately from the producer, with one queued chunk of backpressure.
  let demand = true;
  let resume: (() => void) | undefined;
  const wake = () => {
    const resolve = resume;
    resume = undefined;
    resolve?.();
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      void (async () => {
        try {
          while (!cancelled) {
            while (!demand && !cancelled) {
              await new Promise<void>((resolve) => {
                resume = resolve;
              });
            }
            if (cancelled) return;
            demand = false;
            const next = await iterator.next();
            if (cancelled) return;
            if (next.done) {
              const tail = decoder.decode();
              if (tail) controller.enqueue(padCompleteSseChunk(encoder.encode(tail)));
              controller.close();
              return;
            }
            // Decode with stream:true so a multibyte character split across
            // network chunks is never passed to the SDK as broken UTF-8.
            const text = decoder.decode(next.value, { stream: true });
            if (!text) {
              demand = true;
              continue;
            }
            controller.enqueue(padCompleteSseChunk(encoder.encode(text)));
            demand = controller.desiredSize === null || controller.desiredSize > 0;
          }
        } catch (error) {
          if (!cancelled) controller.error(error);
        }
      })();
    },
    pull() {
      if (cancelled) return;
      demand = true;
      wake();
    },
    async cancel() {
      cancelled = true;
      demand = true;
      wake();
      // Destroy the pinned response first so a pending iterator.next() is
      // released, then close the async iterator as well.
      try {
        cancel();
      } finally {
        await iterator.return?.();
      }
    },
  });
}

/**
 * Build an SDK client whose network I/O still goes through ALAMINN's DNS-pinned
 * SSRF helpers. SDK serialization and response parsing remain SDK-owned, while
 * ALAMINN retains credential resolution, endpoint validation, redirects,
 * response bounds and cancellation.
 */
export function createCerebrasClient(
  config: CerebrasSdkClientConfig,
  options: { stream: boolean; timeoutMs: number },
): Cerebras {
  if (!config.apiKey?.trim()) throw new Error("Cerebras API key is not configured.");
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
    throw new Error("Cerebras timeout must be a positive number.");
  }

  // Provider resolution has already handled environment whitespace; preserve
  // decrypted database credentials exactly as the existing REST adapter did.
  const apiKey = config.apiKey;
  const normalizedBase = normalizeOpenAiBaseUrl(config.baseUrl);
  const endpointUrl = `${normalizedBase}/chat/completions`;
  const sdkBaseUrl = cerebrasSdkBaseUrl(config.baseUrl);
  const expectedSdkUrl = new URL(`${sdkBaseUrl}/v1/chat/completions`);

  const pinnedFetch: SdkFetch = async (input, init) => {
    // The generated SDK method uses this fixed path. Verify it before mapping
    // back to ALAMINN's configured endpoint; never follow an ambient URL.
    const actualUrl = new URL(requestUrl(input));
    if (
      actualUrl.origin !== expectedSdkUrl.origin ||
      actualUrl.pathname !== expectedSdkUrl.pathname ||
      actualUrl.search !== expectedSdkUrl.search
    ) {
      throw new Error("Cerebras SDK generated an unexpected request endpoint.");
    }

    const headers = requestHeaders(init, apiKey, options.stream);
    const body = requestBodyText(init?.body);
    const signal = init?.signal ?? undefined;
    const method = init?.method ?? "POST";

    if (!options.stream) {
      const response = await pinnedConfiguredRequest(endpointUrl, {
        method,
        headers,
        body,
        signal,
        timeoutMs: options.timeoutMs,
        rejectRedirects: true,
        maxResponseBytes: MAX_COMPLETION_RESPONSE_BYTES,
      });
      return sdkResponse(response.status, response.headers, new Uint8Array(response.body));
    }

    const response = await pinnedConfiguredStream(endpointUrl, {
      method,
      headers,
      body,
      signal,
      timeoutMs: options.timeoutMs,
    });
    if (response.status === 204) {
      response.cancel();
      return sdkResponse(response.status, response.headers, null);
    }
    if (response.status < 200 || response.status >= 300) {
      // The SDK calls response.text() for non-2xx responses. Buffer only a
      // bounded error prefix instead of allowing an unbounded upstream body.
      const errorBody = await boundedStreamErrorBody(response.body, response.cancel);
      return sdkResponse(response.status, response.headers, new Uint8Array(errorBody));
    }
    const bodyStream = readableFromAsyncIterable(response.body, response.cancel);
    return sdkResponse(response.status, response.headers, bodyStream);
  };

  return new Cerebras({
    // Explicit values are intentional: do not let SDK environment defaults
    // replace ALAMINN's resolved credential or validated base URL.
    apiKey,
    baseURL: sdkBaseUrl,
    timeout: options.timeoutMs,
    maxRetries: 0,
    warmTCPConnection: false,
    defaultHeaders: { Authorization: `Bearer ${apiKey}` },
    fetch: pinnedFetch,
  });
}

/** Use the SDK's JSON completion API for a non-streaming request. */
export async function createCerebrasJsonCompletion(
  client: Cerebras,
  params: Record<string, unknown>,
  options: { signal?: AbortSignal; timeoutMs: number },
): Promise<unknown> {
  const { stream: _stream, ...nonStreamingParams } = params;
  const result = await client.chat.completions.create(
    nonStreamingParams as unknown as Cerebras.ChatCompletionCreateParams,
    { signal: options.signal, timeout: options.timeoutMs, maxRetries: 0 },
  );
  return result;
}

/** Use the SDK's streaming completion API and expose its cancellation handle. */
export async function createCerebrasStreamCompletion(
  client: Cerebras,
  params: Record<string, unknown>,
  options: { signal?: AbortSignal; timeoutMs: number },
): Promise<CerebrasSdkStream> {
  const result = await client.chat.completions.create(
    { ...params, stream: true } as unknown as Cerebras.ChatCompletionCreateParams,
    { signal: options.signal, timeout: options.timeoutMs, maxRetries: 0 },
  );
  return result as unknown as CerebrasSdkStream;
}

/** SDK HTTP errors carry a numeric status; connection/parsing errors do not. */
export function cerebrasSdkErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object" || !("status" in error)) return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" && Number.isFinite(status) ? status : undefined;
}
