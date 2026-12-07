import { isIP } from "node:net";

import { createHash, randomUUID } from "node:crypto";
import { hitSharedWindow } from "@/lib/security/rate-limit";

/**
 * Bounded in-memory fixed-window rate limiter for sensitive endpoints.
 * Keyed by ip(+email). Backed by the shared bounded store in
 * @/lib/security/rate-limit (expired-key sweep + oldest-first eviction), so
 * spoofed keys cannot exhaust heap memory.
 */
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
  const result = hitSharedWindow(key, limit, windowMs);
  return { ok: result.allowed, retryAfterSec: result.retryAfterSec };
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

/**
 * Key for rate limiting a request.
 *
 * `clientIp()` is the reverse-proxy-controlled address, which is always
 * present behind the deployed Nginx. When it is missing (local development,
 * or a misconfigured deployment that exposes the app directly) every caller
 * used to collapse into the single bucket "unknown": one client could then
 * spend the whole allowance for everybody, and a shared NAT looked like one
 * attacker. Such requests are keyed by a coarse fingerprint instead, so
 * unrelated clients no longer share a bucket. The fingerprint is client
 * controlled and therefore only a fairness heuristic — the hard cap is the
 * limiter's bounded key space.
 */
export function rateLimitKey(req: Request): string {
  const ip = trustedProxyIp(req.headers.get("x-real-ip"));
  if (ip) return ip;
  const material = [
    req.headers.get("user-agent") ?? "",
    req.headers.get("accept-language") ?? "",
    req.headers.get("sec-ch-ua") ?? "",
  ].join("|");
  const digest = createHash("sha256").update(material).digest("hex").slice(0, 24);
  return `unknown:${digest}`;
}

/** Correlation id for logging when no request id is in scope. */
export function newErrorId(): string {
  return randomUUID();
}
