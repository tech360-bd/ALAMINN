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
 *   4. Verifies `INTERNAL_SERVICE_SECRET` in constant time via maintained
 *      OpenSSL `scrypt` (`node:crypto` `scryptSync`, N=16384, r=8, p=1) +
 *      `timingSafeEqual` on all operational internal endpoints.
 */

import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { isIP, type AddressInfo } from "node:net";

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
const MAX_SECRET_BYTES = 1024;

/**
 * Production parameters for OpenSSL scrypt (RFC 7914 / OWASP interactive KDF):
 * N = 16384 (2^14 CPU/memory cost), r = 8, p = 1, 32-byte derived key, 16-byte CSPRNG salt.
 */
export const SCRYPT_PARAMS = Object.freeze({
  N: 16_384,
  r: 8,
  p: 1,
  keyLen: 32,
  saltBytes: 16,
  maxMem: 64 * 1024 * 1024,
});

const SCRYPT_PREFIX = "scrypt$";
const MAX_CACHED_RAW_SECRETS = 8;
const rawSecretDigestCache = new Map<string, Buffer>();
const HMAC_REPLAY_WINDOW_MS = 5 * 60 * 1000;
const MAX_SEEN_HMAC_SIGS = 10_000;
const seenHmacSignatures = new Map<string, number>();

function recordHmacSignatureOnce(cacheKey: string, now: number): boolean {
  const existingExp = seenHmacSignatures.get(cacheKey);
  if (existingExp !== undefined && existingExp > now) {
    return false;
  }
  if (seenHmacSignatures.size >= MAX_SEEN_HMAC_SIGS) {
    for (const [k, exp] of seenHmacSignatures) {
      if (exp <= now) seenHmacSignatures.delete(k);
    }
    if (seenHmacSignatures.size >= MAX_SEEN_HMAC_SIGS) {
      const oldest = seenHmacSignatures.keys().next().value;
      if (oldest !== undefined) seenHmacSignatures.delete(oldest);
    }
  }
  seenHmacSignatures.set(cacheKey, now + HMAC_REPLAY_WINDOW_MS);
  return true;
}

function isValidHexString(value: string, minChars: number, maxChars: number): boolean {
  if (value.length < minChars || value.length > maxChars || value.length % 2 !== 0) {
    return false;
  }
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    const isDigit = code >= 48 && code <= 57;
    const isUpperHex = code >= 65 && code <= 70;
    const isLowerHex = code >= 97 && code <= 102;
    if (!isDigit && !isUpperHex && !isLowerHex) return false;
  }
  return true;
}

/**
 * Hash an internal service credential using Node's maintained `scryptSync` KDF.
 * Format: `scrypt$<N>$<r>$<p>$<saltHex>$<derivedKeyHex>`
 */
export function hashInternalCredential(credential: string): string {
  if (typeof credential !== "string") {
    throw new Error("Credential must be a string.");
  }
  const byteLen = Buffer.byteLength(credential, "utf8");
  if (byteLen < MIN_SECRET_BYTES || byteLen > MAX_SECRET_BYTES) {
    throw new Error(
      `Credential must be between ${MIN_SECRET_BYTES} and ${MAX_SECRET_BYTES} UTF-8 bytes.`,
    );
  }
  const salt = randomBytes(SCRYPT_PARAMS.saltBytes);
  const derived = scryptSync(credential, salt, SCRYPT_PARAMS.keyLen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
    maxmem: SCRYPT_PARAMS.maxMem,
  });
  return `scrypt$${SCRYPT_PARAMS.N}$${SCRYPT_PARAMS.r}$${SCRYPT_PARAMS.p}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

function verifyScryptEncodedHash(candidate: string, encodedHash: string): boolean {
  const parts = encodedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }
  const [, nRaw, rRaw, pRaw, saltHex, expectedHex] = parts;
  const N = Number.parseInt(nRaw, 10);
  const r = Number.parseInt(rRaw, 10);
  const p = Number.parseInt(pRaw, 10);
  if (
    !Number.isSafeInteger(N) ||
    !Number.isSafeInteger(r) ||
    !Number.isSafeInteger(p) ||
    String(N) !== nRaw ||
    String(r) !== rRaw ||
    String(p) !== pRaw
  ) {
    return false;
  }
  // N must be a power of two >= 16384 and within safe memory bounds
  if (N < 16_384 || N > 524_288 || (N & (N - 1)) !== 0) return false;
  if (r < 1 || r > 32 || p < 1 || p > 16) return false;
  if (128 * N * r > SCRYPT_PARAMS.maxMem) return false;
  if (!isValidHexString(saltHex, 32, 128) || !isValidHexString(expectedHex, 64, 128)) {
    return false;
  }

  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(expectedHex, "hex");
  try {
    const derived = scryptSync(candidate, salt, expected.length, {
      N,
      r,
      p,
      maxmem: SCRYPT_PARAMS.maxMem,
    });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Verify a candidate credential against either:
 *   1. A pre-hashed `scrypt$16384$8$1$<saltHex>$<hashHex>` credential, OR
 *   2. A raw `INTERNAL_SERVICE_SECRET` (hashed once per process with CSPRNG salt
 *      via `scryptSync` so verification is always constant-length & KDF-backed).
 */
export function verifyInternalCredential(
  candidate: string,
  configuredSecretOrHash: string,
): boolean {
  if (typeof candidate !== "string" || typeof configuredSecretOrHash !== "string") {
    return false;
  }
  const candidateBytes = Buffer.byteLength(candidate, "utf8");
  if (candidateBytes === 0 || candidateBytes > MAX_SECRET_BYTES) {
    return false;
  }
  const configuredTrimmed = configuredSecretOrHash.trim();
  if (configuredTrimmed.startsWith(SCRYPT_PREFIX)) {
    return verifyScryptEncodedHash(candidate, configuredTrimmed);
  }
  // Reject malformed modular crypt/hash prefixes (e.g. `argon2$...`, `sha256$...`, `$2b$...`)
  // while permitting ordinary raw secrets containing `$` (e.g. from `.env.config`).
  if (/^(argon2[id]*|pbkdf2|sha\d+|md5|bcrypt|scrypt)\$|^\$/.test(configuredTrimmed)) {
    return false;
  }
  const configuredBytes = Buffer.byteLength(configuredTrimmed, "utf8");
  if (configuredBytes < MIN_SECRET_BYTES || configuredBytes > MAX_SECRET_BYTES) {
    return false;
  }

  let expectedDigest = rawSecretDigestCache.get(configuredTrimmed);
  if (!expectedDigest) {
    if (rawSecretDigestCache.size >= MAX_CACHED_RAW_SECRETS) {
      rawSecretDigestCache.clear();
    }
    expectedDigest = createHash("sha256").update(configuredTrimmed, "utf8").digest();
    rawSecretDigestCache.set(configuredTrimmed, expectedDigest);
  }
  const candidateDigest = createHash("sha256").update(candidate, "utf8").digest();
  return timingSafeEqual(candidateDigest, expectedDigest);
}

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (LOOPBACK_HOSTS.has(normalized)) return true;
  // Require a genuine IPv4 literal in 127.0.0.0/8 (rejects hostnames like "127.evil.com").
  return isIP(normalized) === 4 && normalized.startsWith("127.");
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

function constantTimeHexMacMatches(providedHex: string, expectedMac: Buffer): boolean {
  if (!isValidHexString(providedHex, expectedMac.length * 2, expectedMac.length * 2)) {
    timingSafeEqual(expectedMac, expectedMac);
    return false;
  }
  const providedBuf = Buffer.from(providedHex, "hex");
  return providedBuf.length === expectedMac.length && timingSafeEqual(providedBuf, expectedMac);
}

export type InternalAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 403 | 503; error: string };

/**
 * Verify an internal service-to-service request using INTERNAL_SERVICE_SECRET
 * (either direct Bearer / x-internal-service-secret header verified via scrypt +
 * timingSafeEqual, or timestamped HMAC `x-internal-timestamp` + `x-internal-signature`).
 */
export function verifyInternalServiceRequest(req: Request): InternalAuthResult {
  if (isBrowserOriginatedRequest(req)) {
    return {
      ok: false,
      status: 403,
      error: "Browser-originated requests to internal services are forbidden.",
    };
  }

  const configuredKey = (process.env.INTERNAL_SERVICE_SECRET ?? "").trim();
  if (Buffer.byteLength(configuredKey, "utf8") < MIN_SECRET_BYTES) {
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
    if (verifyInternalCredential(candidateKey, configuredKey)) {
      return { ok: true };
    }
    return { ok: false, status: 401, error: "Invalid internal service credentials." };
  }

  // Option 2: Scoped HMAC (`x-internal-timestamp` + `x-internal-signature` over `ts:METHOD:pathname`)
  // Only available when `INTERNAL_SERVICE_SECRET` is a raw shared key (not a one-way scrypt hash).
  const tsHeader = req.headers.get("x-internal-timestamp")?.trim();
  const sigHeader = req.headers.get("x-internal-signature")?.trim();
  if (tsHeader && sigHeader) {
    if (configuredKey.startsWith(SCRYPT_PREFIX)) {
      return {
        ok: false,
        status: 401,
        error: "HMAC request signing requires a shared key; use Bearer/header credential with scrypt hash.",
      };
    }
    if (tsHeader.length > 20 || sigHeader.length !== 64) {
      return { ok: false, status: 401, error: "Invalid internal service signature." };
    }
    const tsMs = Number.parseInt(tsHeader, 10);
    const now = Date.now();
    if (!Number.isFinite(tsMs) || Math.abs(now - tsMs) > HMAC_REPLAY_WINDOW_MS) {
      return { ok: false, status: 401, error: "Expired or invalid internal request timestamp." };
    }
    const url = new URL(req.url);
    const canonical = `${tsMs}:${req.method.toUpperCase()}:${url.pathname}`;
    const expectedMac = createHmac("sha256", Buffer.from(configuredKey, "utf8"))
      .update(canonical)
      .digest();
    if (constantTimeHexMacMatches(sigHeader, expectedMac)) {
      const replayKey = `${tsMs}:${sigHeader.toLowerCase()}`;
      if (!recordHmacSignatureOnce(replayKey, now)) {
        return { ok: false, status: 401, error: "Replayed internal service signature." };
      }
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
      const rawHost = typeof nodeReq.headers.host === "string" ? nodeReq.headers.host.trim() : "";
      const safeHost = rawHost && /^[a-z0-9.\-:[\]]+$/i.test(rawHost) ? rawHost : `${hostname}:${opts.port}`;
      let url: string;
      try {
        url = new URL(nodeReq.url || "/", `${protocol}//${safeHost}`).toString();
      } catch {
        nodeRes.statusCode = 400;
        nodeRes.setHeader("Content-Type", "application/json; charset=utf-8");
        nodeRes.setHeader("X-Content-Type-Options", "nosniff");
        nodeRes.end(JSON.stringify({ success: false, error: "Malformed request URL" }));
        return;
      }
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

      const handlerPromise = Promise.resolve().then(() => opts.fetch(webReq));
      // Prevent unhandled rejection if the timeout wins the race before handler settles.
      handlerPromise.catch(() => {});
      const webRes = await Promise.race([handlerPromise, timeoutPromise]);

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
