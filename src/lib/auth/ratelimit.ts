import { isIP } from "node:net";

/**
 * Bounded in-memory fixed-window rate limiter for sensitive endpoints.
 * Keyed by ip(+email). Caps total keys (`MAX_BUCKETS`) with expired-key sweep
 * and oldest-insertion eviction so spoofed keys cannot exhaust heap memory.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 10_000;
const buckets = new Map<string, Bucket>();
let nextSweep = 0;

export interface RateLimitOptions {
  key: string;
  limit: number;
  windowMs: number;
}

export function rateLimit({
  key,
  limit,
  windowMs,
}: RateLimitOptions): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (now >= nextSweep || buckets.size >= MAX_BUCKETS) {
    for (const [id, value] of buckets) {
      if (value.resetAt <= now) buckets.delete(id);
    }
    nextSweep = now + 60_000;
  }

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (!buckets.has(key) && buckets.size >= MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) buckets.delete(oldestKey);
    }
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
