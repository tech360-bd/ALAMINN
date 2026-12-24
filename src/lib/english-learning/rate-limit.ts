import { hitSharedWindow, resetSharedWindow } from "@/lib/security/rate-limit";

/**
 * English Learning — bounded in-memory rate limiter.
 * --------------------------------------------------------------------
 * Delegates to `hitSharedWindow` in `src/lib/security/rate-limit.ts`: one
 * bounded, process-local fixed-window counter store (not a per-module Map,
 * and not a sliding window). Keys are IP hashes, session IDs, or other
 * stable identifiers supplied by the caller.
 *
 * Mirrors `src/lib/higher-study/rate-limit.ts`. NOT a distributed rate
 * limiter (`limit × instances` across replicas) — acceptable for public
 * APIs where the goal is to deter scripted abuse rather than enforce a
 * hard quota; critical auth routes can use the optional Redis backend
 * via `RATE_LIMIT_REDIS_URL`.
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
