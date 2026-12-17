import { createHash, randomUUID } from "node:crypto";
import { isIP } from "node:net";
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

/**
 * Explicit opt-in for trusting reverse-proxy forwarding headers (`X-Real-IP`).
 *
 * Defaults to `false` (fail closed) so direct exposure to the internet can
 * NEVER allow a caller to spoof `X-Real-IP` or `X-Forwarded-For` to bypass
 * rate limits or poison audit logs.
 *
 * Set `TRUST_PROXY=true` (or `1`) ONLY when the application is reachable
 * exclusively through a trusted reverse proxy (Caddy, Nginx, OpenLiteSpeed)
 * that unconditionally overwrites `X-Real-IP` with the peer socket address.
 */
export function isTrustedProxyEnabled(): boolean {
  const raw = process.env.TRUST_PROXY?.trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

/**
 * Return a syntactically valid address from the reverse-proxy-controlled
 * header ONLY when `TRUST_PROXY` is explicitly enabled.
 */
export function trustedProxyIp(value: string | null | undefined): string | null {
  if (!isTrustedProxyEnabled()) return null;
  const candidate = value?.trim();
  return candidate && isIP(candidate) ? candidate : null;
}

/**
 * Strip caller-controlled forwarding headers. When `TRUST_PROXY` is enabled
 * and the proxy set a valid `X-Real-IP`, both `x-real-ip` and `x-forwarded-for`
 * are normalized to that single verified address; otherwise both are removed.
 */
export function normalizeProxyIpHeaders(headers: Headers): Headers {
  const normalized = new Headers(headers);
  const ip = trustedProxyIp(normalized.get("x-real-ip"));
  normalized.delete("x-forwarded-for");
  normalized.delete("x-real-ip");
  // Strip CDN/proxy forwarding headers that the application cannot authenticate
  // directly; when running behind Cloudflare, the trusted edge proxy must verify
  // the peer CIDR and rewrite $remote_addr -> X-Real-IP instead.
  normalized.delete("cf-connecting-ip");
  normalized.delete("true-client-ip");
  normalized.delete("forwarded");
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
 * `clientIp()` is the reverse-proxy-controlled address, present only when
 * `TRUST_PROXY=true` and the proxy overwrote `X-Real-IP`. When it is missing
 * (local development, or direct exposure without a trusted proxy) every caller
 * used to collapse into the single bucket "unknown": one client could then
 * spend the whole allowance for everybody. Such requests are keyed by a coarse
 * fingerprint instead so unrelated clients do not share one bucket, while the
 * limiter's bounded key space caps memory.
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
