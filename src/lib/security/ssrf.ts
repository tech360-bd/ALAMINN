/**
 * Canonical SSRF, IMDS, IPv4/IPv6/mapped-IPv6, DNS-pinning, and redirect guard
 * plus the single shared DNS-pinned outbound HTTP/HTTPS client (`pinnedHttpRequest`).
 * -----------------------------------------------------------------------------
 * Shared across outbound webhooks, UCI source fetching, integration connectors,
 * ecosystem copilot (LiteLLM), and knowledge-library ingestion.
 */
import type { LookupAddress } from "node:dns";
import { lookup as defaultDnsLookup } from "node:dns/promises";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

const blockedV4 = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // Cloud IMDS (169.254.169.254) & link-local
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedV4.addSubnet(address, bits, "ipv4");
}

const loopbackV4 = new BlockList();
loopbackV4.addSubnet("127.0.0.0", 8, "ipv4");

const globalUnicastV6 = new BlockList();
globalUnicastV6.addSubnet("2000::", 3, "ipv6");

const blockedV6 = new BlockList();
for (const [address, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7], // Unique local (ULA)
  ["fe80::", 10], // Link-local
  ["fec0::", 10], // Deprecated site-local
  ["ff00::", 8], // Multicast
  ["100::", 64], // Discard-only
  ["2001::", 23], // IETF protocol assignments / Teredo
  ["2001:db8::", 32], // Documentation
  ["2002::", 16], // 6to4
  ["3fff::", 20], // Documentation
  ["64:ff9b::", 96], // NAT64 well-known prefix
  ["64:ff9b:1::", 48], // NAT64 local-use
] as const) {
  blockedV6.addSubnet(address, bits, "ipv6");
}

const DISALLOWED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
  "instance-data",
  "169.254.169.254",
  "fd00:ec2::254",
]);

/**
 * Extracts an embedded IPv4 address from IPv4-mapped or IPv4-compatible IPv6
 * literals (`::ffff:127.0.0.1`, `::ffff:7f00:1`, `0:0:0:0:0:ffff:a9fe:a9fe`).
 */
export function extractEmbeddedIpv4(rawV6: string): string | null {
  const normalized = rawV6.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const dottedMatch = normalized.match(/^(?:::ffff:|0{0,4}(?::0{0,4}){4}:ffff:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dottedMatch && isIP(dottedMatch[1]) === 4) {
    return dottedMatch[1];
  }
  const hexMatch = normalized.match(/^(?:::ffff:|0{0,4}(?::0{0,4}){4}:ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMatch) {
    const hi = Number.parseInt(hexMatch[1], 16);
    const lo = Number.parseInt(hexMatch[2], 16);
    const candidate = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    if (isIP(candidate) === 4) return candidate;
  }
  return null;
}

export function isLoopbackIpAddress(rawAddress: string): boolean {
  const cleaned = rawAddress.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const embeddedV4 = extractEmbeddedIpv4(cleaned);
  if (embeddedV4) return loopbackV4.check(embeddedV4, "ipv4");
  const family = isIP(cleaned);
  if (family === 4) return loopbackV4.check(cleaned, "ipv4");
  if (family === 6) return cleaned === "::1" || cleaned === "0:0:0:0:0:0:0:1";
  return false;
}

/**
 * True iff `rawAddress` is a globally routable public unicast IPv4 or IPv6 address.
 */
export function isPublicIpAddress(rawAddress: string): boolean {
  const cleaned = rawAddress.trim().replace(/^\[|\]$/g, "").split("%")[0];
  const embeddedV4 = extractEmbeddedIpv4(cleaned);
  if (embeddedV4) {
    return !blockedV4.check(embeddedV4, "ipv4");
  }
  const family = isIP(cleaned);
  if (family === 4) {
    return !blockedV4.check(cleaned, "ipv4");
  }
  if (family === 6) {
    return globalUnicastV6.check(cleaned, "ipv6") && !blockedV6.check(cleaned, "ipv6");
  }
  return false;
}

export function isDisallowedHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (DISALLOWED_HOSTNAMES.has(host)) return true;
  if (
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".local") ||
    host.endsWith(".home.arpa") ||
    host.endsWith(".svc") ||
    host.endsWith(".cluster.local")
  ) {
    return true;
  }
  // Numeric/hex/octal single-label IPv4 obfuscation (e.g., 2130706433 or 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return true;
  return false;
}

export function isDevLoopbackHost(cleanHost: string): boolean {
  const lower = cleanHost.trim().toLowerCase();
  return lower === "127.0.0.1" || lower === "localhost" || lower === "::1";
}

export type DnsLookupAllFn = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<LookupAddress[]>;

export interface SafeUrlValidationOptions {
  requireHttps?: boolean;
  allowLoopbackInDev?: boolean;
  /**
   * Explicit opt-in for a trusted local service (e.g. local Ollama): permits
   * loopback literals or `localhost` in any environment, while still blocking
   * all private LAN / metadata addresses and requiring loopback DNS answers.
   */
  allowLocalService?: boolean;
  resolveDns?: boolean;
  signal?: AbortSignal;
  customLookup?: DnsLookupAllFn;
}

/**
 * Synchronous structural + IP literal SSRF validation.
 */
export function assertSafeOutboundUrlSync(
  rawUrl: string,
  options: Omit<SafeUrlValidationOptions, "resolveDns" | "signal" | "customLookup"> = {},
): URL {
  const requireHttps = options.requireHttps ?? true;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("URLs must not embed credentials.");
  }

  if (requireHttps) {
    if (parsed.protocol !== "https:") {
      throw new Error("URL must use HTTPS.");
    }
  } else if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http:// or https:// URLs are allowed.");
  }

  const cleanHost = parsed.hostname.replace(/^\[|\]$/g, "");
  const isDevLoopbackAllowed =
    Boolean(options.allowLoopbackInDev) &&
    process.env.NODE_ENV !== "production" &&
    isDevLoopbackHost(cleanHost);
  const isLocalServiceAllowed = Boolean(options.allowLocalService) && isDevLoopbackHost(cleanHost);

  if (!isDevLoopbackAllowed && !isLocalServiceAllowed) {
    if (isDisallowedHostname(cleanHost)) {
      throw new Error("URL must not target loopback, internal, or cloud metadata hosts.");
    }
    if (isIP(cleanHost) !== 0 || extractEmbeddedIpv4(cleanHost) !== null) {
      if (!isPublicIpAddress(cleanHost)) {
        throw new Error("URL must not target loopback, link-local, or private IP addresses.");
      }
    }
  }

  return parsed;
}

/**
 * Asynchronous SSRF validation with DNS resolution check: verifies that every
 * resolved A/AAAA record for `hostname` is a public unicast IP address (or a
 * loopback address strictly when `allowLoopbackInDev` is true in non-production
 * and the hostname is `localhost`).
 */
export async function assertSafeOutboundUrl(
  rawUrl: string,
  options: SafeUrlValidationOptions = {},
): Promise<{ url: URL; pinnedAddress?: { address: string; family: 4 | 6 } }> {
  const url = assertSafeOutboundUrlSync(rawUrl, options);
  const cleanHost = url.hostname.replace(/^\[|\]$/g, "");

  if (options.resolveDns === false) {
    return { url };
  }

  const family = isIP(cleanHost);
  if (family === 4 || family === 6) {
    return { url, pinnedAddress: { address: cleanHost, family } };
  }

  const allowLoopback =
    isDevLoopbackHost(cleanHost) &&
    (Boolean(options.allowLocalService) ||
      (Boolean(options.allowLoopbackInDev) && process.env.NODE_ENV !== "production"));

  const signal = options.signal ?? AbortSignal.timeout(5_000);
  signal.throwIfAborted();
  const resolveFn: DnsLookupAllFn =
    options.customLookup ??
    ((host, opts) => defaultDnsLookup(host, opts));

  let onAbort: (() => void) | undefined;
  try {
    const records = await Promise.race([
      resolveFn(cleanHost, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => {
        onAbort = () => reject(signal.reason ?? new Error("DNS resolution timed out"));
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);

    const addressPermitted = (addr: string) =>
      allowLoopback ? isLoopbackIpAddress(addr) : isPublicIpAddress(addr);

    if (!records.length || records.some((r) => !addressPermitted(r.address))) {
      throw new Error(
        allowLoopback
          ? "Loopback hostname did not resolve exclusively to loopback addresses."
          : "Hostname does not resolve exclusively to public IP addresses.",
      );
    }
    const first = records[0];
    return {
      url,
      pinnedAddress: {
        address: first.address,
        family: first.family === 6 ? 6 : 4,
      },
    };
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

/**
 * SSRF guard for operator-configured outbound endpoints (custom AI provider
 * base URLs, Ollama Cloud overrides, configured site URL). Public hosts must
 * use HTTPS and resolve exclusively to public IPs; loopback is permitted only
 * as an explicit local-service opt-in (`allowLocalInProd` for trusted local
 * daemons such as `ollama serve` on localhost).
 */
export async function resolveSafeConfiguredUrl(
  rawUrl: string,
  options: { allowLocalInProd?: boolean; signal?: AbortSignal } = {},
): Promise<{ url: URL; allowLocal: boolean; pinnedAddress?: { address: string; family: 4 | 6 } }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL.");
  }
  const isLoopback = isDevLoopbackHost(parsed.hostname.replace(/^\[|\]$/g, ""));
  const allowLocal =
    isLoopback && (process.env.NODE_ENV !== "production" || options.allowLocalInProd === true);
  const resolved = await assertSafeOutboundUrl(rawUrl, {
    requireHttps: !allowLocal,
    allowLocalService: allowLocal,
    signal: options.signal ?? AbortSignal.timeout(5_000),
  });
  return { ...resolved, allowLocal };
}

export async function assertSafeConfiguredUrl(
  rawUrl: string,
  options: { allowLocalInProd?: boolean; signal?: AbortSignal } = {},
): Promise<URL> {
  return (await resolveSafeConfiguredUrl(rawUrl, options)).url;
}

export interface PinnedHttpRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  signal?: AbortSignal;
  requireHttps?: boolean;
  allowLoopbackInDev?: boolean;
  /** Explicit opt-in for a trusted local daemon (loopback only), in any environment. */
  allowLocalService?: boolean;
  /** Maximum response bytes buffered (default 1 MiB). Set 0 to discard body. */
  maxResponseBytes?: number;
  /** Rejects 3xx responses instead of following them (default true, fail-closed). */
  rejectRedirects?: boolean;
  /** Skip reading body for non-2xx responses (returns empty buffer). */
  discardNon2xxBody?: boolean;
  /** Optional custom DNS resolver (for unit tests). */
  customLookup?: DnsLookupAllFn;
  /** Optional pre-resolved pinned address (skips duplicate lookup). */
  pinnedAddress?: { address: string; family: 4 | 6 };
}

export interface PinnedHttpResponse {
  status: number;
  headers: IncomingHttpHeaders;
  location?: string;
  contentType?: string;
  body: Buffer;
  finalUrl: string;
}

/**
 * Shared DNS-pinned, redirect-safe, socket-isolated (`agent: false`) HTTP/HTTPS
 * request helper. Validates and resolves the target hostname once, then pins
 * the verified IP directly into the socket's `lookup` callback while preserving
 * the original hostname for `Host` and TLS SNI/certificate verification.
 */
export async function pinnedHttpRequest(
  rawUrl: string | URL,
  options: PinnedHttpRequestOptions = {},
): Promise<PinnedHttpResponse> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxResponseBytes ?? 1024 * 1024;
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs);

  const urlStr = typeof rawUrl === "string" ? rawUrl : rawUrl.toString();
  const validated = options.pinnedAddress
    ? {
        url: assertSafeOutboundUrlSync(urlStr, {
          requireHttps: options.requireHttps ?? true,
          allowLoopbackInDev: options.allowLoopbackInDev ?? false,
          allowLocalService: options.allowLocalService ?? false,
        }),
        pinnedAddress: options.pinnedAddress,
      }
    : await assertSafeOutboundUrl(urlStr, {
        requireHttps: options.requireHttps ?? true,
        allowLoopbackInDev: options.allowLoopbackInDev ?? false,
        allowLocalService: options.allowLocalService ?? false,
        resolveDns: true,
        signal,
        customLookup: options.customLookup,
      });

  const targetUrl = validated.url;
  const pinned = validated.pinnedAddress;
  const isHttps = targetUrl.protocol === "https:";
  const requestFn = isHttps ? httpsRequest : httpRequest;
  const cleanHost = targetUrl.hostname.replace(/^\[|\]$/g, "");
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.body !== undefined) {
    const hasContentLength = Object.keys(headers).some((k) => k.toLowerCase() === "content-length");
    if (!hasContentLength) {
      headers["Content-Length"] = String(Buffer.byteLength(options.body));
    }
  }

  return await new Promise<PinnedHttpResponse>((resolve, reject) => {
    const req = requestFn(
      targetUrl,
      {
        method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
        signal,
        agent: false,
        ...(isHttps && isIP(cleanHost) === 0 ? { servername: cleanHost } : {}),
        ...(pinned
          ? {
              family: pinned.family,
              lookup: (_host, _opts, cb) => cb(null, pinned.address, pinned.family),
            }
          : {}),
        headers,
      },
      (res) => {
        const status = res.statusCode ?? 502;
        const location = typeof res.headers.location === "string" ? res.headers.location : undefined;
        const contentType =
          typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : undefined;

        if ((options.rejectRedirects ?? true) && status >= 300 && status < 400) {
          res.destroy();
          reject(
            Object.assign(new Error(`Redirects are not permitted (status ${status}).`), {
              code: "SSRF_REDIRECT_BLOCKED",
              status,
            }),
          );
          return;
        }

        if (maxBytes === 0 || (options.discardNon2xxBody && (status < 200 || status >= 300))) {
          res.destroy();
          resolve({ status, headers: res.headers, location, contentType, body: Buffer.alloc(0), finalUrl: targetUrl.href });
          return;
        }

        const declaredLength = Number(res.headers["content-length"]);
        if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
          res.destroy();
          reject(Object.assign(new Error("Response exceeds size limit."), { code: "RESPONSE_TOO_LARGE" }));
          return;
        }

        let size = 0;
        const chunks: Buffer[] = [];
        res.on("error", reject);
        res.on("data", (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += buf.length;
          if (size > maxBytes) {
            res.destroy();
            reject(Object.assign(new Error("Response exceeds size limit."), { code: "RESPONSE_TOO_LARGE" }));
            return;
          }
          chunks.push(buf);
        });
        res.on("end", () => {
          resolve({
            status,
            headers: res.headers,
            location,
            contentType,
            body: Buffer.concat(chunks),
            finalUrl: targetUrl.href,
          });
        });
      },
    );
    req.on("error", reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

/**
 * DNS-pinned request for operator-configured outbound endpoints.
 *
 * Validates and resolves the URL once, then hands the *exact* verified IP to
 * `pinnedHttpRequest` so Node's HTTP client never performs a second DNS lookup
 * (which would reintroduce a DNS-rebinding TOCTOU gap). The original hostname
 * is retained for Host / TLS SNI / certificate verification, redirects are
 * rejected by default, and responses are bounded.
 */
export async function pinnedConfiguredRequest(
  rawUrl: string,
  options: Omit<PinnedHttpRequestOptions, "requireHttps" | "allowLoopbackInDev" | "allowLocalService" | "pinnedAddress" | "customLookup"> & {
    allowLocalInProd?: boolean;
  },
): Promise<PinnedHttpResponse> {
  const { allowLocalInProd, ...rest } = options;
  const resolved = await resolveSafeConfiguredUrl(rawUrl, {
    allowLocalInProd,
    signal: rest.signal,
  });
  return pinnedHttpRequest(resolved.url.toString(), {
    ...rest,
    requireHttps: !resolved.allowLocal,
    allowLocalService: resolved.allowLocal,
    pinnedAddress: resolved.pinnedAddress,
    rejectRedirects: rest.rejectRedirects ?? true,
  });
}

export interface PinnedStreamResponse {
  status: number;
  headers: IncomingHttpHeaders;
  contentType?: string;
  /** Response body as it arrives. Consumers must drain it or call `cancel`. */
  body: AsyncIterable<Buffer>;
  /** Destroys the upstream connection (client disconnect, early stop). */
  cancel: () => void;
  finalUrl: string;
}

/**
 * Streaming counterpart of `pinnedConfiguredRequest`: identical URL
 * validation, DNS pinning, redirect rejection and socket isolation, but the
 * body is returned as it arrives instead of being buffered. Used for
 * token-level streaming from operator-configured model providers.
 *
 * `timeoutMs` bounds time to response headers only; a healthy stream may run
 * longer. Cancelling the caller's `signal` tears the connection down.
 */
export async function pinnedConfiguredStream(
  rawUrl: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Buffer;
    timeoutMs?: number;
    signal?: AbortSignal;
    allowLocalInProd?: boolean;
  },
): Promise<PinnedStreamResponse> {
  const headerTimeoutMs = options.timeoutMs ?? 30_000;
  const resolved = await resolveSafeConfiguredUrl(rawUrl, {
    allowLocalInProd: options.allowLocalInProd,
    signal: options.signal,
  });
  const targetUrl = resolved.url;
  const pinned = resolved.pinnedAddress;
  const isHttps = targetUrl.protocol === "https:";
  const requestFn = isHttps ? httpsRequest : httpRequest;
  const cleanHost = targetUrl.hostname.replace(/^\[|\]$/g, "");
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.body !== undefined && !Object.keys(headers).some((k) => k.toLowerCase() === "content-length")) {
    headers["Content-Length"] = String(Buffer.byteLength(options.body));
  }
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) onCallerAbort();
  else options.signal?.addEventListener("abort", onCallerAbort, { once: true });
  const headerTimer = setTimeout(() => controller.abort(new Error("Upstream response timed out.")), headerTimeoutMs);

  try {
    return await new Promise<PinnedStreamResponse>((resolve, reject) => {
      const req = requestFn(
        targetUrl,
        {
          method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
          signal: controller.signal,
          agent: false,
          ...(isHttps && isIP(cleanHost) === 0 ? { servername: cleanHost } : {}),
          ...(pinned
            ? {
                family: pinned.family,
                lookup: (_host, _opts, cb) => cb(null, pinned.address, pinned.family),
              }
            : {}),
          headers,
        },
        (res) => {
          clearTimeout(headerTimer);
          const status = res.statusCode ?? 502;
          if (status >= 300 && status < 400) {
            res.destroy();
            reject(Object.assign(new Error(`Redirects are not permitted (status ${status}).`), { code: "SSRF_REDIRECT_BLOCKED", status }));
            return;
          }
          const contentType = typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : undefined;
          resolve({
            status,
            headers: res.headers,
            contentType,
            body: res,
            cancel: () => {
              res.destroy();
              controller.abort();
            },
            finalUrl: targetUrl.href,
          });
        },
      );
      req.on("error", (err) => {
        clearTimeout(headerTimer);
        reject(err);
      });
      if (options.body !== undefined) req.write(options.body);
      req.end();
    });
  } catch (error) {
    clearTimeout(headerTimer);
    options.signal?.removeEventListener("abort", onCallerAbort);
    throw error;
  }
}
