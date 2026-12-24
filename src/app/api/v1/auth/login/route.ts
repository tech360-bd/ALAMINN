import { withObservability } from "@/lib/observability";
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
import { clientIp, rateLimitKey } from "@/lib/auth/ratelimit";
import { decryptTotpSecret, getMfaRecord, MfaCorruptError } from "@/lib/auth/mfa";
import {
  clearMfaChallengeCookie,
  createMfaChallengeToken,
  setMfaChallengeCookie,
} from "@/lib/auth/mfa-challenge";
import { getSuperAdminMfaPolicy, isMfaPrivilegedRole } from "@/lib/auth/mfa-policy";
import {
  consumeCriticalRateLimit,
  isDistributedRateLimitEnabled,
} from "@/lib/security/rate-limit-distributed";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;

function ok(data: unknown, message = "OK", meta: Record<string, unknown> = {}) {
  return NextResponse.json(
    { success: true, message, data, meta, errors: [] },
    { headers: NO_STORE },
  );
}
function fail(message: string, errors: unknown[] = [], status = 400) {
  return NextResponse.json(
    { success: false, message, error: message, data: null, meta: {}, errors },
    { status, headers: NO_STORE },
  );
}

// ─── Rate limiting (local bounded map + distributed Redis when configured) ──
const loginAttempts = new BoundedRateLimitMap(5000);
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60_000; // 15 min
const LOCK_MS = 15 * 60_000; // 15 min lockout after 5 fails

function ipHash(req: NextRequest) {
  return createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 16);
}

function rlClientDigest(req: NextRequest) {
  return createHash("sha256").update(rateLimitKey(req)).digest("hex").slice(0, 16);
}

function attemptKey(clientDigest: string, email: string) {
  return `${clientDigest}:${createHash("sha256").update(email).digest("hex").slice(0, 16)}`;
}

/**
 * POST /api/v1/auth/login
 * Body: { email, password }
 *
 * Validates credentials against the User table (scrypt-hashed passwordHash).
 * When MFA is enabled (on canonical `User.mfaEnabled` columns OR a legacy
 * `Setting` `mfa_totp:admin:<id>` row), issues a single-use, password- and
 * sessionVersion-bound HttpOnly `admin_mfa_challenge` cookie and requires
 * completion at `POST /api/v1/auth/mfa/challenge`. Corrupted/undecryptable
 * MFA state fails closed (503).
 */
export const POST = withObservability(async function POST(req: NextRequest) {
  try {
    const auditIp = ipHash(req);
    const clientDigest = rlClientDigest(req);
    const now = Date.now();
    const ipEntry = loginAttempts.get(`ip:${clientDigest}`);

    // Loose client-wide ceiling so shared NAT users are not locked out by 5 typos.
    if (ipEntry?.locked && typeof ipEntry.lockUntil === "number" && now < ipEntry.lockUntil) {
      const minsLeft = Math.ceil((ipEntry.lockUntil - now) / 60_000);
      return fail(
        `Too many failed attempts. Try again in ${minsLeft} minute(s).`,
        ["rate_limited_locked"],
        429,
      );
    }

    const body = await readBoundedJsonOrThrow(req).catch(() => null);
    if (!body || typeof body !== "object") return fail("Invalid request body.");

    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (!email || !password) {
      return fail("Email and password are required.", ["credentials_required"], 422);
    }
    if (password.length > 1024) return fail("Invalid input.", ["input_too_long"], 422);

    const compositeKey = attemptKey(clientDigest, email);
    const acctKey = `acct:${createHash("sha256").update(email).digest("hex").slice(0, 16)}`;
    for (const candidate of [loginAttempts.get(compositeKey), loginAttempts.get(acctKey)]) {
      if (candidate?.locked && typeof candidate.lockUntil === "number" && now < candidate.lockUntil) {
        const minsLeft = Math.ceil((candidate.lockUntil - now) / 60_000);
        return fail(
          `Too many failed attempts. Try again in ${minsLeft} minute(s).`,
          ["rate_limited_locked"],
          429,
        );
      }
    }

    if (isDistributedRateLimitEnabled()) {
      const [pairRl, acctRl, ipRl] = await Promise.all([
        consumeCriticalRateLimit({ key: `login:pair:${compositeKey}`, limit: MAX_ATTEMPTS * 2, windowMs: WINDOW_MS }),
        consumeCriticalRateLimit({ key: `login:${acctKey}`, limit: MAX_ATTEMPTS * 6, windowMs: WINDOW_MS }),
        consumeCriticalRateLimit({ key: `login:ip:${clientDigest}`, limit: MAX_ATTEMPTS * 12, windowMs: WINDOW_MS }),
      ]);
      const blocked = !pairRl.allowed ? pairRl : !acctRl.allowed ? acctRl : !ipRl.allowed ? ipRl : null;
      if (blocked) {
        return fail(
          blocked.degraded
            ? "Login is temporarily unavailable. Please try again shortly."
            : `Too many login attempts. Try again in ${blocked.retryAfterSec}s.`,
          [blocked.degraded ? "rate_limit_backend_unavailable" : "rate_limited"],
          blocked.degraded ? 503 : 429,
        );
      }
    }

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
      const bump = (key: string, max: number) => {
        const prev = loginAttempts.get(key);
        const cur = prev && now < prev.reset ? prev : { count: 0, reset: now + WINDOW_MS, locked: false, lockUntil: 0 };
        cur.count += 1;
        if (cur.count >= max) {
          cur.locked = true;
          cur.lockUntil = now + LOCK_MS;
        }
        loginAttempts.set(key, cur);
        return cur;
      };
      const current = bump(compositeKey, MAX_ATTEMPTS);
      bump(acctKey, MAX_ATTEMPTS * 3);
      bump(`ip:${clientDigest}`, MAX_ATTEMPTS * 6);

      if (isDistributedRateLimitEnabled()) {
        await Promise.all([
          consumeCriticalRateLimit({ key: `login-fail:pair:${compositeKey}`, limit: MAX_ATTEMPTS, windowMs: WINDOW_MS }),
          consumeCriticalRateLimit({ key: `login-fail:${acctKey}`, limit: MAX_ATTEMPTS * 3, windowMs: WINDOW_MS }),
        ]).catch(() => null);
      }

      // Audit log (failed login) — actor unknown
      try {
        await db.auditLog.create({
          data: {
            action: "auth.login_failed",
            resource: "user",
            resourceId: user?.id || "unknown",
            meta: JSON.stringify({ email, attempt: current.count }),
            ipHash: auditIp,
          },
        });
      } catch {
        // no-op — audit log failure must not block login-failure handling
      }

      // Send a security alert only for active accounts after 3+ failed attempts.
      if (user && user.status === "active" && current.count >= 3) {
        const { sendTransactional } = await import("@/lib/email");
        await sendTransactional(
          "securityAlert",
          {
            recipientName: user.name || user.email,
            alertType: "Repeated failed login attempts",
            description: `${current.count} failed login attempts were detected on your account.`,
            timestamp: new Date().toISOString(),
            ipHash: auditIp,
            actionRequired:
              "If this was not you, sign in and change your password. Your account will be temporarily locked after 5 failed attempts.",
          },
          {
            to: user.email,
            ipHash: auditIp,
            triggeredBy: "auth.login_failed",
          },
        ).catch(() => null);
      }

      return fail("Invalid email or password.", ["credentials_invalid"], 401);
    }

    // Validate role
    const role = normalizeRole(user.role);
    if (!role || !ALL_ROLES.includes(role)) {
      return fail("Account has an invalid role. Contact an administrator.", ["role_invalid"], 403);
    }

    // MFA second factor: correct password alone NEVER issues a session for an enrolled user.
    // Canonical source: `User.mfaEnabled` / `User.mfaSecretEncrypted`.
    // Legacy compatibility: `Setting` `mfa_totp:admin:<user.id>` (auto-migrated on verification).
    // Corrupted or undecryptable MFA configuration always fails closed (503).
    let legacyMfa = null;
    try {
      if (typeof (db as { setting?: { findUnique?: unknown } }).setting?.findUnique === "function") {
        legacyMfa = await getMfaRecord("admin", user.id);
      }
    } catch (error) {
      if (error instanceof MfaCorruptError) {
        return fail("MFA configuration unavailable. Contact an administrator.", ["mfa_unavailable"], 503);
      }
      throw error;
    }

    if (user.mfaEnabled) {
      if (!user.mfaSecretEncrypted) {
        return fail("MFA configuration unavailable. Contact an administrator.", ["mfa_unavailable"], 503);
      }
      try {
        decryptTotpSecret(user.mfaSecretEncrypted);
      } catch {
        return fail("MFA configuration unavailable. Contact an administrator.", ["mfa_unavailable"], 503);
      }
      const { token: challengeToken, expiresAt } = await createMfaChallengeToken({
        userId: user.id,
        email: user.email,
        role,
        passwordHash: user.passwordHash,
        sessionVersion: user.sessionVersion,
        source: "user",
      });
      const res = ok({ mfaRequired: true }, "MFA required.");
      setMfaChallengeCookie(res, challengeToken, expiresAt);
      return res;
    }

    if (legacyMfa?.enabled) {
      try {
        decryptTotpSecret(legacyMfa.enc);
      } catch {
        return fail("MFA configuration unavailable. Contact an administrator.", ["mfa_unavailable"], 503);
      }
      const { token: challengeToken, expiresAt } = await createMfaChallengeToken({
        userId: user.id,
        email: user.email,
        role,
        passwordHash: user.passwordHash,
        sessionVersion: user.sessionVersion,
        source: "legacy_setting",
      });
      const res = ok({ mfaRequired: true }, "MFA required.");
      setMfaChallengeCookie(res, challengeToken, expiresAt);
      return res;
    }

    // Enrollment policy for both SUPER_ADMIN and OWNER.
    // Fails closed by default in production unless explicitly overridden with `warn`.
    const mfaPolicy = getSuperAdminMfaPolicy();
    const mfaEnrollmentRequired = isMfaPrivilegedRole(role);
    if (mfaEnrollmentRequired && mfaPolicy.required) {
      try {
        await db.auditLog.create({
          data: {
            actorId: user.id,
            action: "auth.mfa_enrollment_required_block",
            resource: "user",
            resourceId: user.id,
            meta: JSON.stringify({ role, mode: mfaPolicy.mode, deadline: mfaPolicy.deadline }),
            ipHash: auditIp,
          },
        });
      } catch {
        // best-effort audit
      }
      return fail(
        `MFA enrollment is required for ${role} accounts before signing in.`,
        ["mfa_enrollment_required"],
        403,
      );
    }
    if (mfaEnrollmentRequired && mfaPolicy.explicitWarnOverride) {
      console.warn(
        `[auth/login] WARNING: privileged ${role} account (${user.id}) signed in without MFA under explicit SUPER_ADMIN_MFA_ENFORCEMENT=warn override.`,
      );
    }

    // Reset composite failure count on success
    loginAttempts.delete(compositeKey);

    const sessionId = randomUUID();
    const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);
    const rehash = needsPasswordRehash(user.passwordHash)
      ? await hashPassword(password).catch(() => undefined)
      : undefined;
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

    try {
      await db.auditLog.create({
        data: {
          actorId: user.id,
          action: "auth.login_success",
          resource: "user",
          resourceId: user.id,
          meta: JSON.stringify({ role }),
          ipHash: auditIp,
        },
      });
    } catch {
      // no-op
    }

    const res = ok(
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role,
        },
        ...(mfaEnrollmentRequired ? { mfaEnrollmentRequired: true, mfaSetupRequired: true } : {}),
        expiresAt: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
      },
      "Signed in.",
    );
    clearMfaChallengeCookie(res);
    return res;
  } catch (e) {
    console.error("[auth/login] error", e);
    return fail("Internal error.", ["server_error"], 500);
  }
});
