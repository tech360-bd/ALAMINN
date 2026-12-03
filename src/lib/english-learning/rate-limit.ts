import { hitSharedWindow, resetSharedWindow } from "@/lib/security/rate-limit";

/**
 * English Learning — simple in-memory rate limiter.
 * --------------------------------------------------------------------
 * Per-key request counter using a sliding 1-minute window stored in a
 * Map. Designed for use inside Next.js route handlers (one bucket per
 * IP hash, session ID, or any other stable identifier).
 *
 * Mirrors `src/lib/higher-study/rate-limit.ts`. NOT a distributed rate
 * limiter — acceptable for the public APIs where the primary goal is
 * to deter scripted abuse rather than enforce hard quotas.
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
