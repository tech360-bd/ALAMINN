/**
 * Cron request authentication (header-only).
 * --------------------------------------------------------------------------
 * Authenticates `/api/cron/*` requests exclusively via HTTP headers
 * (`x-cron-secret` or `Authorization: Bearer <CRON_SECRET>`).
 *
 * SECURITY:
 *   - Fail closed (503) when `CRON_SECRET` is missing or shorter than 16 chars
 *     in production.
 *   - Query-string `?secret=` is explicitly rejected so shared secrets never
 *     appear in reverse-proxy access logs, CDN logs, or Referer headers.
 *   - Constant-time comparison via `timingSafeEqual`.
 */
import { timingSafeEqual } from "crypto";
import type { NextRequest } from "next/server";

export type CronAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; error: string };

function extractHeaderSecret(request: NextRequest): string | null {
  const direct = request.headers.get("x-cron-secret")?.trim();
  if (direct) return direct;

  const authHeader = request.headers.get("authorization")?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token) return token;
  }
  return null;
}

export function verifyCronAuth(request: NextRequest): CronAuthResult {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length === 0) {
    return {
      ok: false,
      status: 503,
      error: "CRON_SECRET not configured",
    };
  }
  if (process.env.NODE_ENV === "production" && Buffer.byteLength(secret, "utf8") < 32) {
    return {
      ok: false,
      status: 503,
      error: "CRON_SECRET must be at least 32 bytes in production",
    };
  }

  // Explicitly reject query-parameter secrets even if someone supplies them.
  if (request.nextUrl.searchParams.has("secret")) {
    return {
      ok: false,
      status: 401,
      error: "Query-string ?secret= is not permitted; send x-cron-secret header instead",
    };
  }

  const provided = extractHeaderSecret(request);
  if (!provided) {
    return {
      ok: false,
      status: 401,
      error: "Missing x-cron-secret or Authorization: Bearer header",
    };
  }

  const a = Buffer.from(secret, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
  try {
    if (!timingSafeEqual(a, b)) {
      return { ok: false, status: 401, error: "Unauthorized" };
    }
    return { ok: true };
  } catch {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
}
