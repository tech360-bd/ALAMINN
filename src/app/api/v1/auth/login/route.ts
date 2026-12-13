import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  verifyPasswordWithDummy,
  setSessionCookie,
  hashPassword,
  needsPasswordRehash,
  PasswordBusyError,
  TOKEN_TTL_SECONDS,
  createToken,
} from "@/lib/auth";
import { normalizeRole, ALL_ROLES } from "@/lib/rbac";
import { createHash, randomUUID } from "crypto";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import { clientIp } from "@/lib/auth/ratelimit";
import { createMfaChallengeToken, setMfaChallengeCookie } from "@/lib/auth/mfa-challenge";
import { consumeCriticalRateLimit, isDistributedRateLimitEnabled } from "@/lib/security/rate-limit-distributed";
import { getSuperAdminMfaPolicy } from "@/lib/auth/mfa-policy";

export const dynamic = "force-dynamic";

function ok(data: unknown, message = "OK", meta: Record<string, unknown> = {}) {
  return NextResponse.json({ success: true, message, data, meta, errors: [] });
}
function fail(message: string, errors: unknown[] = [], status = 400) {
  return NextResponse.json(
    { success: false, message, error: message, data: null, meta: {}, errors },
    { status }
  );
}

// ─── Rate limiting (per IP hash) ────────────────────────────────────────
// Process-local, bounded map. Multi-instance deployments should enforce
// limits in a shared store; this provides defense-in-depth and memory bounds.
const loginAttempts = new BoundedRateLimitMap(5000);
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60_000; // 15 min
const LOCK_MS = 15 * 60_000; // 15 min lockout after 5 fails

function ipHash(req: NextRequest) {
  return createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 16);
}

/**
 * POST /api/v1/auth/login
 * Body: { email, password }
 *
 * Validates credentials against the User table (scrypt-hashed passwordHash).
 * On success, sets an HMAC-signed session cookie and returns a redacted
 * session object. Never returns the password hash or any user secret.
 */
export async function POST(req: NextRequest) {
  try {
    const hash = ipHash(req);
    const now = Date.now();
    const entry = loginAttempts.get(hash);

    // Enforce lockout
    if (entry?.locked && typeof entry.lockUntil === "number" && now < entry.lockUntil) {
      const minsLeft = Math.ceil((entry.lockUntil - now) / 60_000);
      return fail(
        `Too many failed attempts. Try again in ${minsLeft} minute(s).`,
        ["rate_limited_locked"],
        429
      );
    }

    // When a shared Redis/Valkey limiter is configured, enforce it on every attempt
    // and fail closed on backend errors. In single-instance mode, the local
    // failure-counting limiter below preserves the original success-does-not-count behavior.
    if (isDistributedRateLimitEnabled()) {
      const distributed = await consumeCriticalRateLimit({
        key: `admin-login:${hash}`,
        limit: MAX_ATTEMPTS,
        windowMs: WINDOW_MS,
      });
      if (!distributed.allowed) {
        return fail(
          distributed.degraded
            ? "Authentication is temporarily unavailable. Please try again shortly."
            : `Too many failed attempts. Try again in ${distributed.retryAfterSec}s.`,
          [distributed.degraded ? "rate_limit_backend_unavailable" : "rate_limited"],
          distributed.degraded ? 503 : 429
        );
      }
    }

    const body = await readBoundedJsonOrThrow(req).catch(() => null);
    if (!body || typeof body !== "object") return fail("Invalid request body.");

    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (!email || !password) return fail("Email and password are required.", ["credentials_required"], 422);
    if (password.length > 1024) return fail("Invalid input.", ["input_too_long"], 422);

    // Find the user
    const user = await db.user.findUnique({ where: { email } });
    // Always run a verification at the current cost, even for unknown accounts,
    // so response timing does not reveal whether the email exists.
    let valid: boolean;
    try {
      valid = await verifyPasswordWithDummy(password, user?.passwordHash);
    } catch (error) {
      if (error instanceof PasswordBusyError) {
        return fail("Login is temporarily busy. Please try again in a few seconds.", ["password_busy"], 503);
      }
      throw error;
    }

    if (!user || !user.passwordHash || !valid || user.status !== "active") {
      // Increment failure count
      const current = entry && now < entry.reset ? entry : { count: 0, reset: now + WINDOW_MS, locked: false, lockUntil: 0 };
      current.count += 1;
      if (current.count >= MAX_ATTEMPTS) {
        current.locked = true;
        current.lockUntil = now + LOCK_MS;
      }
      loginAttempts.set(hash, current);

      // Audit log (failed login) — actor unknown
      try {
        await db.auditLog.create({
          data: {
            action: "auth.login_failed",
            resource: "user",
            resourceId: user?.id || "unknown",
            meta: JSON.stringify({ email, attempt: current.count }),
            ipHash: hash,
          },
        });
      } catch {
        // no-op — audit log failure must not block login-failure handling
      }

      // Send a security alert to the account owner after 3+ failed attempts
      // on a known email. Email failure never crashes the login flow.
      if (user && current.count >= 3) {
        const { sendTransactional } = await import("@/lib/email");
        await sendTransactional(
          "securityAlert",
          {
            recipientName: user.name || user.email,
            alertType: "Repeated failed login attempts",
            description: `${current.count} failed login attempts were detected on your account.`,
            timestamp: new Date().toISOString(),
            ipHash: hash,
            actionRequired:
              "If this was not you, sign in and change your password. Your account will be temporarily locked after 5 failed attempts.",
          },
          {
            to: user.email,
            ipHash: hash,
            triggeredBy: "auth.login_failed",
          }
        ).catch(() => null);
      }

      return fail("Invalid email or password.", ["credentials_invalid"], 401);
    }

    // Validate role
    const role = normalizeRole(user.role);
    if (!role || !ALL_ROLES.includes(role)) {
      return fail("Account has an invalid role. Contact an administrator.", ["role_invalid"], 403);
    }

    // MFA second factor: correct password alone does not issue a session.
    const mfa = await getMfaRecord("admin", user.id);
    if (mfa?.enabled) {
      const mfaChallenge = await createMfaChallenge("admin", user.id);
      return ok({ mfaRequired: true, mfaChallenge }, "MFA required.");
    }
    // Enrollment transition for SUPER_ADMINs (no lockout; flagged for setup).
    const mfaEnrollmentRequired = role === "SUPER_ADMIN";

    // Reset failure count on success
    loginAttempts.delete(hash);

    // Upgrade legacy bcrypt/scrypt hashes to the current policy now that the
    // plaintext is available. A failed upgrade must not block the login.
    const rehash = needsPasswordRehash(user.passwordHash)
      ? await hashPassword(password).catch(() => undefined)
      : undefined;

    // MFA enforcement for SUPER_ADMIN accounts.
    // - MFA enabled: password is verified, but a second factor is required before
    //   any admin session is created.
    // - MFA not enabled: allow login (migration-safe, no lockout) but report that
    //   MFA setup is required so the admin can enroll immediately.
    const isSuperAdmin = role === "SUPER_ADMIN";
    const mfaEnabled = Boolean((user as { mfaEnabled?: boolean }).mfaEnabled);
    if (isSuperAdmin && mfaEnabled) {
      const updated = await db.$transaction(async (tx) => {
        const changed = await tx.user.updateMany({
          where: { id: user.id, passwordHash: user.passwordHash, role: user.role, status: "active" },
          data: { lastLoginAt: new Date(), ...(rehash ? { passwordHash: rehash } : {}) },
        });
        return changed.count === 1;
      });
      if (!updated) return fail("Invalid email or password.", ["credentials_invalid"], 401);

      const challenge = await createMfaChallengeToken({
        userId: user.id,
        email: user.email,
        role,
      });
      try {
        await db.auditLog.create({
          data: {
            actorId: user.id,
            action: "auth.mfa_challenge_required",
            resource: "user",
            resourceId: user.id,
            meta: JSON.stringify({ role }),
            ipHash: hash,
          },
        });
      } catch {
        // no-op
      }

      const res = ok(
        {
          mfaRequired: true,
          challengeExpiresAt: challenge.expiresAt.toISOString(),
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            role,
          },
        },
        "MFA verification required.",
      );
      setMfaChallengeCookie(res, challenge.token, challenge.expiresAt);
      return res;
    }

    // SUPER_ADMIN without MFA: controlled rollout.
    // Default policy is warn (no lockout) but flags setup as required.
    // When enforcement is required (env or deadline), block session issuance.
    const mfaPolicy = isSuperAdmin ? getSuperAdminMfaPolicy() : null;
    if (isSuperAdmin && !mfaEnabled && mfaPolicy?.required) {
      try {
        await db.auditLog.create({
          data: {
            actorId: user.id,
            action: "auth.mfa_enrollment_required_block",
            resource: "user",
            resourceId: user.id,
            meta: JSON.stringify({ role, mode: mfaPolicy.mode, deadline: mfaPolicy.deadline }),
            ipHash: hash,
          },
        });
      } catch {
        // no-op
      }
      return fail(
        "Multi-factor authentication enrollment is required for this SUPER_ADMIN account. Enroll MFA using the documented recovery procedure or contact a system administrator.",
        ["mfa_enrollment_required"],
        403
      );
    }
    if (isSuperAdmin && !mfaEnabled) {
      try {
        await db.auditLog.create({
          data: {
            actorId: user.id,
            action: "auth.mfa_setup_required",
            resource: "user",
            resourceId: user.id,
            meta: JSON.stringify({ role, mode: mfaPolicy?.mode ?? "warn", deadline: mfaPolicy?.deadline ?? null }),
            ipHash: hash,
          },
        });
      } catch {
        // no-op
      }
    }

    // Lock/recheck the credential used for verification before creating a
    // session. Password reset/update locks this same user row and removes
    // sessions in its transaction; an old password cannot race a reset.
    const sessionId = randomUUID();
    const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);
    const issued = await db.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash, role: user.role, status: "active" },
        data: { lastLoginAt: new Date(), ...(rehash ? { passwordHash: rehash } : {}) },
      });
      if (changed.count !== 1) return false;
      await tx.adminSession.create({ data: { id: sessionId, userId: user.id, expiresAt } });
      return true;
    });
    if (!issued) return fail("Invalid email or password.", ["credentials_invalid"], 401);
    const token = await createToken(user.id, role, {
      email: user.email,
      name: user.name,
      sessionId,
      sessionVersion: user.sessionVersion,
    });
    await setSessionCookie(token);

    // Audit log (successful login)
    try {
      await db.auditLog.create({
        data: {
          actorId: user.id,
          action: "auth.login_success",
          resource: "user",
          resourceId: user.id,
          meta: JSON.stringify({ role, mfaEnabled: isSuperAdmin ? mfaEnabled : undefined }),
          ipHash: hash,
        },
      });
    } catch {
      // no-op — audit log failure must not block successful login
    }

    return ok(
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role,
        },
        mfaSetupRequired: isSuperAdmin && !mfaEnabled,
        expiresAt: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
      },
      "Signed in."
    );
  } catch (e) {
    console.error("[auth/login] error", e);
    return fail("Internal error.", ["server_error"], 500);
  }
}

