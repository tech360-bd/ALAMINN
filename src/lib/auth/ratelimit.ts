import { isIP } from "node:net";

/**
 * In-memory fixed-window rate limiter for sensitive endpoints (login, password
 * reset, registration). Keyed by ip(+email). Per-process; production
 * deployments behind a shared load balancer should point LOGIN_RATE_LIMIT_* at
 * a shared store — the limiter interface stays identical.
 *
 * Client IPs are accepted only from X-Real-IP, which the checked-in reverse
 * proxy configurations overwrite. X-Forwarded-For is deliberately not trusted:
 * Nginx appends to it, so a caller could otherwise choose the first rate-limit
 * key themselves. Keep the proxy's X-Real-IP overwrite in sync with any active
 * deployment configuration.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
let nextSweep = 0;

export interface RateLimitOptions {
  key: string;
  limit: number;
  windowMs: number;
}

export function rateLimit({ key, limit, windowMs }: RateLimitOptions): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (now >= nextSweep) {
    for (const [id, value] of buckets) if (value.resetAt <= now) buckets.delete(id);
    nextSweep = now + 60_000;
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterSec: 0 };
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return { ok: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { ok: true, retryAfterSec: 0 };
}

/** Return a syntactically valid address from the reverse-proxy-controlled header. */
export function trustedProxyIp(value: string | null | undefined): string | null {
  const candidate = value?.trim();
  return candidate && isIP(candidate) ? candidate : null;
}

/**
 * Normalize forwarding headers at the request boundary for framework or
 * dependency consumers. Application handlers should use clientIp() directly
 * and never parse X-Forwarded-For. When the proxy-controlled X-Real-IP is
 * absent or invalid, remove both forwarding values rather than preserving a
 * caller-supplied address.
 */
export function normalizeProxyIpHeaders(headers: Headers): Headers {
  const normalized = new Headers(headers);
  const ip = trustedProxyIp(normalized.get("x-real-ip"));
  normalized.delete("x-forwarded-for");
  normalized.delete("x-real-ip");
  if (ip) {
    normalized.set("x-forwarded-for", ip);
    normalized.set("x-real-ip", ip);
  }
  return normalized;
}

export function clientIp(req: Request): string {
  return trustedProxyIp(req.headers.get("x-real-ip")) ?? "unknown";
}
