import { hitSharedWindow, resetSharedWindow } from "@/lib/security/rate-limit";

/**
 * Higher Study — bounded in-memory rate limiter.
 * --------------------------------------------------------------------
 * Delegates to `hitSharedWindow` in `src/lib/security/rate-limit.ts`: one
 * bounded, process-local fixed-window counter store (not a per-module Map,
 * and not a sliding window). Keys are IP hashes, session IDs, or other
 * stable identifiers supplied by the caller.
 *
 * NOT a distributed rate limiter — requests across multiple server
 * instances each maintain their own counters, so the effective limit is
 * `limit × instances`. Acceptable for the Higher Study public APIs where
 * the goal is to deter scripted abuse rather than enforce a hard quota;
 * critical auth routes additionally use the optional shared Redis backend
 * (`RATE_LIMIT_REDIS_URL`) in `src/lib/security/rate-limit-distributed.ts`.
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
