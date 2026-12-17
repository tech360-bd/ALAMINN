import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashResetToken, newResetToken } from "@/lib/auth/reset-token";
import { env } from "@/lib/env";
import { createHash } from "crypto";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import { rateLimitKey } from "@/lib/auth/ratelimit";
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
// Password-reset endpoints are high-value targets for account enumeration
// and email-flooding attacks. Cap to 5 requests per 15 minutes per IP.
// Even though the response is identical whether or not the email exists,
// rate-limiting prevents an attacker from triggering mass emails or
// hammering the DB lookup.
const forgotAttempts = new BoundedRateLimitMap(5000);
const FORGOT_LIMIT = 5;
const FORGOT_WINDOW_MS = 15 * 60_000;

function forgotRateLimited(key: string): boolean {
  const now = Date.now();
  const entry = forgotAttempts.get(key);
  if (!entry || now > entry.reset) {
    forgotAttempts.set(key, { count: 1, reset: now + FORGOT_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > FORGOT_LIMIT;
}

/**
 * POST /api/v1/auth/forgot-password
 * Body: { email }
 *
 * Looks up the user by email. If found, generates a single-use reset token
 * (32 random bytes, hex) and emails a link containing it. Only the token's
 * SHA-256 digest is stored (User.passwordResetToken) together with a 1-hour
 * expiry, so the database never holds a usable credential.
 *
 * If no email transport is configured, or the send fails, NO token is stored:
 * a reset link that can never be delivered is an unusable credential that
 * silently blocks the real account owner from resetting their password.
 *
 * The response is identical whether or not the email exists — never leaks
 * account existence. Always writes an AuditLog entry.
 */
export async function POST(req: NextRequest) {
  try {
    const ip = ipHash(req);

    // Rate limit BEFORE the DB lookup so an attacker can't brute-force
    // email enumeration. Returns the same response shape so the limit
    // itself doesn't leak.
    if (forgotRateLimited(ip)) {
      return fail(
        "Too many password-reset requests. Please try again later.",
        ["rate_limited"],
        429
      );
    }
    if (isDistributedRateLimitEnabled()) {
      const distributed = await consumeCriticalRateLimit({
        key: `forgot-password:${ip}`,
        limit: FORGOT_LIMIT,
        windowMs: FORGOT_WINDOW_MS,
      });
      if (!distributed.allowed) {
        return fail(
          distributed.degraded
            ? "Password reset is temporarily unavailable. Please try again shortly."
            : "Too many password-reset requests. Please try again later.",
          [distributed.degraded ? "rate_limit_backend_unavailable" : "rate_limited"],
          distributed.degraded ? 503 : 429
        );
      }
    }

    const body = await readBoundedJsonOrThrow(req).catch(() => null);
    if (!body || typeof body !== "object") return fail("Invalid request body.");

    const email = String(body.email || "").trim().toLowerCase();
    if (!email) return fail("Email is required.", ["email_required"], 422);

    const startedAt = Date.now();
    const padTiming = async () => {
      const remaining = 250 - (Date.now() - startedAt);
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
    };
    const user = await db.user.findUnique({ where: { email } }).catch(() => null);

    if (user) {
      // Audit log first: the request is recorded whether or not delivery works.
      try {
        await db.auditLog.create({
          data: {
            actorId: user.id,
            action: "auth.password_reset_requested",
            resource: "user",
            resourceId: user.id,
            meta: JSON.stringify({ email }),
            ipHash: ip,
          },
        });
      } catch {
        // no-op — audit log failure must not block the flow
      }

      // Without a transport there is nowhere to deliver a link, so issuing a
      // token would only lock the owner out of the reset flow.
      if (!env().emailConfigured) {
        try {
          await db.auditLog.create({
            data: {
              actorId: user.id,
              action: "auth.password_reset_not_issued",
              resource: "user",
              resourceId: user.id,
              meta: JSON.stringify({ reason: "email_transport_not_configured" }),
              ipHash: ip,
            },
          });
        } catch {
          // no-op
        }
        return ok("If the email exists, a reset link has been sent.");
      }

      const token = newResetToken();
      // Reset link (the admin reset-password page reads ?token=…)
      const resetUrl = `${env().siteUrl}/admin/reset-password?token=${token}`;

      // Deliver first, persist second. Never log raw reset tokens or URLs.
      let delivered = false;
      try {
        const { sendTransactional } = await import("@/lib/email");
        const result: unknown = await sendTransactional(
          "passwordReset",
          {
            name: user.name || user.email,
            resetUrl,
            expiresIn: "1 hour",
          },
          {
            to: user.email,
            ipHash: ip,
            triggeredBy: "auth.password_reset_requested",
            // The token is persisted only when this send succeeds, so a
            // queued retry would deliver a reset link that cannot work.
            durable: false,
          }
        );
        // sendTransactional() reports `success`; older senders reported `ok`.
        const outcome = result as { success?: boolean; ok?: boolean } | null;
        delivered = outcome?.success === true || outcome?.ok === true;
      } catch {
        delivered = false;
      }

      if (!delivered) {
        try {
          await db.auditLog.create({
            data: {
              actorId: user.id,
              action: "auth.password_reset_not_issued",
              resource: "user",
              resourceId: user.id,
              meta: JSON.stringify({ reason: "email_delivery_failed" }),
              ipHash: ip,
            },
          });
        } catch {
          // no-op
        }
        await padTiming();
        return ok("If the email exists, a reset link has been sent.");
      }

      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // +1 hour
      await db.user.update({
        where: { id: user.id },
        data: { passwordResetToken: hashResetToken(token), passwordResetExpiresAt: expiresAt },
      });
    } else {
      // Audit log (no user matched) — still log the attempt so
      // security auditors can spot password-reset enumeration.
      try {
        await db.auditLog.create({
          data: {
            action: "auth.password_reset_requested",
            resource: "user",
            resourceId: "unknown",
            meta: JSON.stringify({ email, matched: false }),
            ipHash: ip,
          },
        });
      } catch {
        // no-op
      }
    }

    // Same response & minimum timing floor whether or not the email matched.
    await padTiming();
    return ok("If the email exists, a reset link has been sent.");
  } catch (e) {
    console.error("[auth/forgot-password] error", e);
    // Even on internal error, don't leak details — return generic 200.
    return ok("If the email exists, a reset link has been sent.");
  }
}
