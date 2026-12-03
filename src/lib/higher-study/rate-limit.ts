import { hitSharedWindow, resetSharedWindow } from "@/lib/security/rate-limit";

/**
 * Higher Study — simple in-memory rate limiter.
 * --------------------------------------------------------------------
 * Per-key request counter using a sliding 1-minute window stored in a
 * Map. Designed for use inside Next.js route handlers (one bucket per
 * IP hash, session ID, or any other stable identifier).
 *
 * NOT a distributed rate limiter — requests across multiple server
 * instances would each maintain their own counter. Acceptable for the
 * Higher Study public APIs where the primary goal is to deter scripted
 * abuse rather than enforce hard quotas.
 *
 * Usage:
 *   import { rateLimit } from "@/lib/higher-study/rate-limit";
 *   if (rateLimit(ipHash, 60)) return jsonResponse(false, "Too many requests", ...);
 */

const WINDOW_MS = 60_000;

/**
 * Returns `true` if the caller has exceeded `maxPerMinute` requests in
 * the current 1-minute window. The first request after the window
 * resets opens a fresh window with count=1.
 */
export function rateLimit(key: string, maxPerMinute: number): boolean {
  // One shared, bounded key space serves every caller; the limit is applied here.
  return !hitSharedWindow(key || "anonymous", maxPerMinute, WINDOW_MS).allowed;
}

/** Test-only helper to reset the limiter state. */
export function __resetRateLimiterForTests(): void {
  resetSharedWindow();
}
