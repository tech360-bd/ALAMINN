export type BoundedBodyError = "invalid_content_length" | "payload_too_large" | "invalid_json" | "invalid_form";

/** Default ceiling for JSON routes without a tighter, documented contract. */
export const DEFAULT_JSON_BODY_LIMIT_BYTES = 1_000_000;

export class BoundedBodyReadError extends Error {
  constructor(
    public readonly status: 400 | 413,
    public readonly code: BoundedBodyError,
  ) {
    super(code);
    this.name = "BoundedBodyReadError";
  }
}

export type BoundedBodyResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: 400 | 413; code: BoundedBodyError };

export type BoundedBytesResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; status: 400 | 413; code: BoundedBodyError };

/**
 * Read a request body without buffering more than `maxBytes` in memory.
 * Content-Length is an early-rejection hint only: streamed bytes are always
 * counted because callers and intermediaries can omit or misstate the header.
 */
export async function readBoundedBytes(
  request: Request,
  maxBytes: number,
): Promise<BoundedBytesResult> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new RangeError("maxBytes must be a positive safe integer");
  }

  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const normalizedLength = declaredLength.trim();
    if (!/^\d+$/.test(normalizedLength) || !Number.isSafeInteger(Number(normalizedLength))) {
      return { ok: false, status: 400, code: "invalid_content_length" };
    }
    if (Number(normalizedLength) > maxBytes) {
      return { ok: false, status: 413, code: "payload_too_large" };
    }
  }

  const reader = request.body?.getReader();
  if (!reader) return { ok: false, status: 400, code: "invalid_json" };

  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, code: "payload_too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, code: "invalid_json" };
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}

/** Incrementally read, UTF-8 decode, and parse a bounded JSON request body. */
export async function readBoundedJson(
  request: Request,
  maxBytes: number,
): Promise<BoundedBodyResult<unknown>> {
  const body = await readBoundedBytes(request, maxBytes);
  if (!body.ok) return body;

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(body.bytes);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, code: "invalid_json" };
  }
}

/**
 * Bounded drop-in for `Request.json()`. Throws a typed error on a malformed or
 * over-limit body so existing route error paths keep working while bytes are
 * still counted incrementally. Use `readBoundedJson` when the route needs to
 * return a distinct 413 response.
 */
export async function readBoundedJsonOrThrow<T = Awaited<ReturnType<Request["json"]>>>(
  request: Request,
  maxBytes = DEFAULT_JSON_BODY_LIMIT_BYTES,
): Promise<T> {
  const result = await readBoundedJson(request, maxBytes);
  if (!result.ok) throw new BoundedBodyReadError(result.status, result.code);
  return result.value as T;
}

/** Incrementally bound a multipart body before handing its bytes to the form parser. */
export async function readBoundedFormData(
  request: Request,
  maxBytes: number,
): Promise<BoundedBodyResult<FormData>> {
  const body = await readBoundedBytes(request, maxBytes);
  if (!body.ok) return body;

  const headers = new Headers(request.headers);
  headers.delete("content-length");
  try {
    const boundedRequest = new Request(request.url, {
      method: request.method,
      headers,
      body: body.bytes.buffer as ArrayBuffer,
    });
    return { ok: true, value: await boundedRequest.formData() };
  } catch {
    return { ok: false, status: 400, code: "invalid_form" };
  }
}
