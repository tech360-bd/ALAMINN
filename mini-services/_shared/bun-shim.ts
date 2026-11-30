/**
 * mini-services/_shared/bun-shim.ts
 * ------------------------------------------------------------------
 * Hardened Node.js / Bun HTTP server shim and internal-service security
 * guards for Alaminn.info mini-services.
 *
 * Security guarantees:
 *   1. Binds to `127.0.0.1` by default. Non-loopback binding requires both
 *      an explicit `hostname` (or `MINI_SERVICE_BIND_HOST`) AND
 *      `MINI_SERVICE_ALLOW_EXTERNAL="true"`.
 *   2. Enforces bounded request body sizes (default 1 MiB -> 413), socket
 *      and handler timeouts (default 30s -> 504), and bounded concurrency
 *      (default 64 in-flight -> 503).
 *   3. Blocks browser-originated requests (`Origin` / cross-site Fetch
 *      Metadata) and never emits permissive wildcard CORS headers.
 *   4. Verifies `INTERNAL_SERVICE_SECRET` in constant time via SHA-256 +
 *      `timingSafeEqual` on all operational internal endpoints.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";

export type ServeHandler = (req: Request) => Response | Promise<Response>;

export interface ServeOptions {
  port: number;
  fetch: ServeHandler;
  hostname?: string;
  maxBodyBytes?: number;
  requestTimeoutMs?: number;
  maxConcurrent?: number;
}

export interface ServerLike {
  port: number;
  hostname: string;
  stop: (closeConnections?: boolean) => void;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);
const DEFAULT_MAX_BODY_BYTES = 1_048_576; // 1 MiB
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_CONCURRENT = 64;
const MIN_SECRET_BYTES = 16;

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return LOOPBACK_HOSTS.has(normalized) || normalized.startsWith("127.");
}

/**
 * Resolve the bind address for an internal mini-service.
 * Defaults to 127.0.0.1 and refuses external network binding unless
 * `MINI_SERVICE_ALLOW_EXTERNAL="true"` is explicitly configured.
 */
export function resolveBindHostname(explicitHostname?: string): string {
  const candidate = (
    explicitHostname ||
    process.env.MINI_SERVICE_BIND_HOST ||
    "127.0.0.1"
  ).trim();

  if (!isLoopbackHostname(candidate) && process.env.MINI_SERVICE_ALLOW_EXTERNAL !== "true") {
    throw new Error(
      `Refusing to bind internal mini-service to non-loopback host "${candidate}". ` +
        `Set MINI_SERVICE_ALLOW_EXTERNAL=true only when protected by a private network firewall.`,
    );
  }
  return candidate;
}

/** Detect browser-originated requests (CORS / cross-site fetch / navigation). */
export function isBrowserOriginatedRequest(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin && origin.trim() !== "") return true;
  const secFetchSite = req.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite && secFetchSite !== "none") return true;
  const secFetchMode = req.headers.get("sec-fetch-mode")?.toLowerCase();
  if (secFetchMode === "cors" || secFetchMode === "no-cors" || secFetchMode === "navigate") {
    return true;
  }
  return false;
}

function constantTimeSecretMatches(provided: string, expected: string): boolean {
  const bufA = Buffer.from(provided, "utf8");
  const bufB = Buffer.from(expected, "utf8");
  if (bufA.length !== bufB.length) {
    timingSafeEqual(bufB, bufB);
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export type InternalAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 403 | 503; error: string };

/**
 * Verify an internal service-to-service request using INTERNAL_SERVICE_SECRET
 * (either direct Bearer / x-internal-service-secret header or timestamped HMAC
 * `x-internal-timestamp` + `x-internal-signature`).
 */
export function verifyInternalServiceRequest(req: Request): InternalAuthResult {
  if (isBrowserOriginatedRequest(req)) {
    return {
      ok: false,
      status: 403,
      error: "Browser-originated requests to internal services are forbidden.",
    };
  }

  const signingKey = (process.env.INTERNAL_SERVICE_SECRET ?? "").trim();
  if (Buffer.byteLength(signingKey, "utf8") < MIN_SECRET_BYTES) {
    return {
      ok: false,
      status: 503,
      error: "Internal service authentication is not configured.",
    };
  }

  // Option 1: Direct header (`x-internal-service-secret` or `Authorization: Bearer`)
  const headerKey = req.headers.get("x-internal-service-secret")?.trim();
  const authorizationHeader = req.headers.get("authorization")?.trim() ?? "";
  const bearerKey = authorizationHeader.toLowerCase().startsWith("bearer ")
    ? authorizationHeader.slice(7).trim()
    : undefined;
  const candidateKey = headerKey || bearerKey;

  if (candidateKey) {
    if (constantTimeSecretMatches(candidateKey, signingKey)) {
      return { ok: true };
    }
    return { ok: false, status: 401, error: "Invalid internal service credentials." };
  }

  // Option 2: Scoped HMAC (`x-internal-timestamp` + `x-internal-signature` over `ts:METHOD:pathname`)
  const tsHeader = req.headers.get("x-internal-timestamp")?.trim();
  const sigHeader = req.headers.get("x-internal-signature")?.trim();
  if (tsHeader && sigHeader) {
    const tsMs = Number.parseInt(tsHeader, 10);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
      return { ok: false, status: 401, error: "Expired or invalid internal request timestamp." };
    }
    const url = new URL(req.url);
    const canonical = `${tsMs}:${req.method.toUpperCase()}:${url.pathname}`;
    const expectedSig = createHmac("sha256", Buffer.from(signingKey, "utf8"))
      .update(canonical)
      .digest("hex");
    if (constantTimeSecretMatches(sigHeader.toLowerCase(), expectedSig.toLowerCase())) {
      return { ok: true };
    }
    return { ok: false, status: 401, error: "Invalid internal service signature." };
  }

  return { ok: false, status: 401, error: "Missing internal service authentication." };
}

/**
 * Guard helper returning a hardened JSON error Response when unauthorized, or
 * `null` when authorized.
 */
export function requireInternalServiceAuth(
  req: Request,
  serviceName: string,
): Response | null {
  const res = verifyInternalServiceRequest(req);
  if (res.ok) return null;
  return internalJsonResponse(
    serviceName,
    { success: false, error: res.error },
    res.status,
  );
}

export function internalJsonResponse(
  serviceName: string,
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(
    JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? Number(v) : v)),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "X-Service": serviceName,
        ...extraHeaders,
      },
    },
  );
}

class PayloadTooLargeError extends Error {
  constructor(limit: number) {
    super(`Request body exceeds ${limit} bytes`);
    this.name = "PayloadTooLargeError";
  }
}

async function readBoundedRequestBuffer(
  nodeReq: import("node:http").IncomingMessage,
  maxBytes: number,
): Promise<Buffer> {
  const declared = nodeReq.headers["content-length"];
  if (declared !== undefined) {
    const parsed = Number.parseInt(Array.isArray(declared) ? declared[0] : declared, 10);
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      nodeReq.resume();
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const raw of nodeReq) {
    const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    total += chunk.length;
    if (total > maxBytes) {
      throw new PayloadTooLargeError(maxBytes);
    }
    chunks.push(chunk);
  }
  return chunks.length === 0 ? Buffer.alloc(0) : Buffer.concat(chunks, total);
}

const isBun =
  typeof (globalThis as { Bun?: unknown }).Bun !== "undefined" &&
  typeof (globalThis as { Bun?: { serve?: unknown } }).Bun?.serve === "function";

async function nodeServe(opts: ServeOptions): Promise<ServerLike> {
  const hostname = resolveBindHostname(opts.hostname);
  const maxBodyBytes =
    opts.maxBodyBytes ??
    (Number.parseInt(process.env.MINI_SERVICE_MAX_BODY_BYTES || "", 10) || DEFAULT_MAX_BODY_BYTES);
  const requestTimeoutMs =
    opts.requestTimeoutMs ??
    (Number.parseInt(process.env.MINI_SERVICE_REQUEST_TIMEOUT_MS || "", 10) ||
      DEFAULT_REQUEST_TIMEOUT_MS);
  const maxConcurrent =
    opts.maxConcurrent ??
    (Number.parseInt(process.env.MINI_SERVICE_MAX_CONCURRENCY || "", 10) ||
      DEFAULT_MAX_CONCURRENT);

  let inFlight = 0;
  const { createServer } = await import("node:http");

  const server = createServer(async (nodeReq, nodeRes) => {
    if (inFlight >= maxConcurrent) {
      nodeRes.statusCode = 503;
      nodeRes.setHeader("Content-Type", "application/json; charset=utf-8");
      nodeRes.setHeader("X-Content-Type-Options", "nosniff");
      nodeRes.end(JSON.stringify({ success: false, error: "Service busy — concurrency limit reached." }));
      return;
    }

    inFlight += 1;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const protocol = "http:";
      const host = nodeReq.headers.host || `${hostname}:${opts.port}`;
      const url = `${protocol}//${host}${nodeReq.url || "/"}`;
      const headers = new Headers();
      for (const [k, v] of Object.entries(nodeReq.headers)) {
        if (Array.isArray(v)) v.forEach((vv) => headers.append(k, vv));
        else if (v !== undefined) headers.set(k, v);
      }

      const method = (nodeReq.method || "GET").toUpperCase();
      const hasBody = method !== "GET" && method !== "HEAD";
      let bodyBuf: Buffer | undefined;
      if (hasBody) {
        bodyBuf = await readBoundedRequestBuffer(nodeReq, maxBodyBytes);
      }

      const webReq = new Request(url, {
        method,
        headers,
        body: bodyBuf && bodyBuf.length > 0 ? new Uint8Array(bodyBuf) : undefined,
      });

      const timeoutPromise = new Promise<Response>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          const err = new Error("Request handler timed out");
          err.name = "RequestTimeoutError";
          reject(err);
        }, requestTimeoutMs);
      });

      const webRes = await Promise.race([Promise.resolve(opts.fetch(webReq)), timeoutPromise]);

      if (nodeRes.writableEnded) return;
      nodeRes.statusCode = webRes.status;
      webRes.headers.forEach((v, k) => nodeRes.setHeader(k, v));
      if (webRes.body) {
        const reader = webRes.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          nodeRes.write(value);
        }
      }
      nodeRes.end();
    } catch (err) {
      if (nodeRes.writableEnded) return;
      const isTooLarge = err instanceof PayloadTooLargeError;
      const isTimeout = err instanceof Error && err.name === "RequestTimeoutError";
      const status = isTooLarge ? 413 : isTimeout ? 504 : 500;
      if (!nodeRes.headersSent) {
        nodeRes.statusCode = status;
        nodeRes.setHeader("Content-Type", "application/json; charset=utf-8");
        nodeRes.setHeader("X-Content-Type-Options", "nosniff");
      }
      nodeRes.end(
        JSON.stringify({
          success: false,
          error: isTooLarge
            ? "Payload too large"
            : isTimeout
              ? "Request timed out"
              : "Internal server error",
        }),
      );
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      inFlight = Math.max(0, inFlight - 1);
    }
  });

  server.requestTimeout = requestTimeoutMs;
  server.headersTimeout = Math.min(15_000, requestTimeoutMs);
  server.keepAliveTimeout = 5_000;

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port, hostname, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo | null;
  const boundPort = addr && typeof addr === "object" ? addr.port : opts.port;

  return {
    port: boundPort,
    hostname,
    stop: (closeConnections?: boolean) => {
      if (closeConnections && typeof server.closeAllConnections === "function") {
        server.closeAllConnections();
      }
      server.close();
    },
  };
}

export const Bun_ = {
  serve: isBun
    ? (opts: ServeOptions) => {
        const hostname = resolveBindHostname(opts.hostname);
        return (globalThis as unknown as { Bun: { serve: (o: ServeOptions) => ServerLike } }).Bun.serve({
          ...opts,
          hostname,
        });
      }
    : (opts: ServeOptions) => nodeServe(opts),
};

export default Bun_;
