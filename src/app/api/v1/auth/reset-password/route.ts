import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { logger } from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { createHash } from "crypto";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import { rateLimitKey } from "@/lib/auth/ratelimit";
import { validatePassword } from "@/lib/auth/password-policy";
import { hashResetToken } from "@/lib/auth/reset-token";
import { isTransientDbError, withDbRetry } from "@/lib/db-retry";
import { consumeCriticalRateLimit, isDistributedRateLimitEnabled } from "@/lib/security/rate-limit-distributed";

export const dynamic = "force-dynamic";

function ok(message: string) {
  return NextResponse.json({ success: true, message, data: null, meta: {}, errors: [] });
}

function fail(message: string, errors: unknown[] = [], status = 400) {
  return NextResponse.json({ success: false, message, data: null, meta: {}, errors }, { status });
}

function ipHash(req: NextRequest): string {
  return createHash("sha256").update(rateLimitKey(req)).digest("hex").slice(0, 16);
}

// ─── Rate limiting (per IP hash) ────────────────────────────────────────
// Cap reset attempts to 10 per 15 minutes per IP. Prevents brute-force
// token guessing (32 hex chars — already infeasible, but rate-limiting
// is defense-in-depth) and audit-log flooding.
const resetAttempts = new BoundedRateLimitMap(5000);
const RESET_LIMIT = 10;
const RESET_WINDOW_MS = 15 * 60_000;

function resetRateLimited(key: string): boolean {
  const now = Date.now();
  const entry = resetAttempts.get(key);
  if (!entry || now > entry.reset) {
    resetAttempts.set(key, { count: 1, reset: now + RESET_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > RESET_LIMIT;
}

/**
 * POST /api/v1/auth/reset-password
 * Body: { token, password }
 *
 * The presented token is hashed and looked up by digest (User.passwordResetToken
 * holds only the SHA-256 digest; see @/lib/auth/reset-token). The lookup and
 * the consuming update both use the digest, so the raw token never touches the
 * database and no equality comparison of secrets is needed. The token is
 * consumed only if the conditional password update succeeds.
 */
export async function POST(req: NextRequest) {
  try {
    const ip = ipHash(req);

    // Rate limit before any DB lookup. Token is 32 hex chars so
    // brute-force is already infeasible, but this prevents audit-log
    // flooding and protects the DB lookup from request storms.
    if (resetRateLimited(ip)) {
      return fail(
        "Too many password-reset attempts. Please try again later.",
        ["rate_limited"],
        429
      );
    }
    if (isDistributedRateLimitEnabled()) {
      const distributed = await consumeCriticalRateLimit({
        key: `reset-password:${ip}`,
        limit: RESET_LIMIT,
        windowMs: RESET_WINDOW_MS,
      });
      if (!distributed.allowed) {
        return fail(
          distributed.degraded
            ? "Password reset is temporarily unavailable. Please try again shortly."
            : "Too many password-reset attempts. Please try again later.",
          [distributed.degraded ? "rate_limit_backend_unavailable" : "rate_limited"],
          distributed.degraded ? 503 : 429
        );
      }
    }

    const body = await readBoundedJsonOrThrow(req).catch(() => null);
    if (!body || typeof body !== "object") return fail("Invalid request body.");

    const token = String(body.token || "").trim();
    const password = body.password;

    if (!token) return fail("Reset token is required.", ["token_required"], 422);
    // Reject anything that is not one of our 64-character hex tokens before
    // hashing it; keeps the lookup index-friendly and avoids needless work.
    if (!/^[0-9a-f]{64}$/.test(token)) {
      return fail("Invalid or expired token.", ["token_invalid"], 400);
    }
    const tokenDigest = hashResetToken(token);
    const passwordError = validatePassword(password);
    if (passwordError) return fail(passwordError.message, [passwordError.code], 422);
    if (typeof password !== "string") return fail("Password is required.", ["password_required"], 422);

    // A second writer can hold the SQLite lock for a moment (another request,
    // a backup, a second process). That is not a server error: retry for up
    // to ~2 s — a reset is rare and user-initiated, so waiting beats failing —
    // and answer 503 rather than 500 if the database stays busy.
    const retry = { attempts: 5, baseDelayMs: 100, maxDelayMs: 800 };
    const user = await withDbRetry(
      () =>
        db.user.findFirst({
          where: {
            passwordResetToken: tokenDigest,
            passwordResetExpiresAt: { gt: new Date() },
          },
        }),
      retry,
    );

    if (!user) {
      // Audit log (invalid/expired token)
      try {
        await db.auditLog.create({
          data: {
            action: "auth.password_reset_failed",
            resource: "user",
            resourceId: "unknown",
            meta: JSON.stringify({ reason: "invalid_or_expired_token" }),
            ipHash: ip,
          },
        });
      } catch {
        // no-op
      }
      return fail("Invalid or expired token.", ["token_invalid"], 400);
    }

    const newHash = await hashPassword(password);

    // Consume the still-valid token and update the password in one atomic
    // database statement. A competing request or newly issued token must not
    // be overwritten after the earlier lookup.
    // The claim is a conditional update, so repeating it is safe: the second
    // attempt simply finds the token already consumed.
    const claimed = await withDbRetry(
      () =>
        db.$transaction(async (tx) => {
          const now = new Date();
          const result = await tx.user.updateMany({
            where: { id: user.id, passwordResetToken: tokenDigest, passwordResetExpiresAt: { gt: now } },
            data: {
              passwordHash: newHash,
              passwordChangedAt: now,
              sessionVersion: { increment: 1 },
              passwordResetToken: null,
              passwordResetExpiresAt: null,
            },
          });
          if (result.count !== 1) return false;
          await tx.adminSession.deleteMany({ where: { userId: user.id } });
          return true;
        }),
      retry,
    );
    if (!claimed) return fail("Invalid or expired token.", ["token_invalid"], 400);

    // Audit log (success)
    try {
      await db.auditLog.create({
        data: {
          actorId: user.id,
          action: "auth.password_reset_completed",
          resource: "user",
          resourceId: user.id,
          meta: JSON.stringify({ email: user.email }),
          ipHash: ip,
        },
      });
    } catch {
      // no-op
    }

    return ok("Password reset. Please sign in.");
  } catch (e) {
    if (isTransientDbError(e)) {
      logger.warn("auth.reset_password_db_busy", { error: e instanceof Error ? e.message : String(e) });
      return NextResponse.json(
        {
          success: false,
          message: "Password reset is temporarily unavailable. Please try again.",
          data: null,
          meta: {},
          errors: ["db_busy"],
        },
        { status: 503, headers: { "Retry-After": "1" } },
      );
    }
    console.error("[auth/reset-password] error", e);
    return fail("Internal error.", ["server_error"], 500);
  }
}
