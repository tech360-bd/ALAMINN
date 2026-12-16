import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash, randomUUID } from "crypto";
import { db } from "@/lib/db";
import { createToken, setSessionCookie, TOKEN_TTL_SECONDS } from "@/lib/auth";
import { normalizeRole } from "@/lib/rbac";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import { clientIp } from "@/lib/auth/ratelimit";
import {
  clearMfaChallengeCookie,
  readMfaChallengeCookie,
  verifyMfaChallengeToken,
} from "@/lib/auth/mfa-challenge";
import {
  decryptMfaSecret,
  parseRecoveryCodeHashes,
  serializeRecoveryCodeHashes,
  verifyAndConsumeRecoveryCode,
  verifyTotpDetailed,
} from "@/lib/auth/mfa";
import { consumeCriticalRateLimit, isDistributedRateLimitEnabled } from "@/lib/security/rate-limit-distributed";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  code: z.string().trim().min(6).max(64),
});

function ok(data: unknown, message = "OK") {
  return NextResponse.json({ success: true, message, data, meta: {}, errors: [] });
}
function fail(message: string, errors: string[], status = 400) {
  return NextResponse.json({ success: false, message, error: message, data: null, meta: {}, errors }, { status });
}

const attempts = new BoundedRateLimitMap(5000);
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 10 * 60_000;
const LOCK_MS = 15 * 60_000;

function ipHash(req: NextRequest) {
  return createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 16);
}

export async function POST(req: NextRequest) {
  const challengeToken = readMfaChallengeCookie(req);
  const challenge = await verifyMfaChallengeToken(challengeToken);
  if (!challenge) {
    const res = fail("MFA challenge is missing or expired. Sign in again.", ["mfa_challenge_invalid"], 401);
    clearMfaChallengeCookie(res);
    return res;
  }

  const key = `mfa:${challenge.userId}:${challenge.challengeId}:${ipHash(req)}`;
  const now = Date.now();
  const entry = attempts.get(key);
  if (entry?.locked && typeof entry.lockUntil === "number" && now < entry.lockUntil) {
    const minsLeft = Math.ceil((entry.lockUntil - now) / 60_000);
    return fail(`Too many MFA attempts. Try again in ${minsLeft} minute(s).`, ["rate_limited_locked"], 429);
  }

  if (isDistributedRateLimitEnabled()) {
    const distributed = await consumeCriticalRateLimit({
      key: `mfa-challenge:${challenge.userId}:${ipHash(req)}`,
      limit: MAX_ATTEMPTS,
      windowMs: WINDOW_MS,
    });
    if (!distributed.allowed) {
      return fail(
        distributed.degraded
          ? "MFA verification is temporarily unavailable. Please try again shortly."
          : `Too many MFA attempts. Try again in ${distributed.retryAfterSec}s.`,
        [distributed.degraded ? "rate_limit_backend_unavailable" : "rate_limited"],
        distributed.degraded ? 503 : 429
      );
    }
  }

  const body = await readBoundedJsonOrThrow(req).catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return fail("A valid MFA code is required.", ["mfa_code_required"], 422);
  }

  const user = await db.user.findUnique({
    where: { id: challenge.userId },
    select: {
      id: true, email: true, name: true, role: true, status: true, sessionVersion: true,
      mfaEnabled: true, mfaSecretEncrypted: true, mfaRecoveryCodesHash: true, mfaLastUsedStep: true,
    },
  });
  if (!user || user.status !== "active") {
    const res = fail("MFA challenge is invalid.", ["mfa_challenge_invalid"], 401);
    clearMfaChallengeCookie(res);
    return res;
  }
  const role = normalizeRole(user.role);
  if (role !== "SUPER_ADMIN" || !user.mfaEnabled) {
    const res = fail("MFA challenge is invalid.", ["mfa_challenge_invalid"], 401);
    clearMfaChallengeCookie(res);
    return res;
  }

  const code = parsed.data.code;
  const secret = decryptMfaSecret(user.mfaSecretEncrypted);
  let verifiedBy: "totp" | "recovery" | null = null;
  let updatedRecoveryHashes: string[] | null = null;
  let usedStep: number | null = null;

  if (secret) {
    const detail = verifyTotpDetailed(secret, code);
    const lastStep = typeof user.mfaLastUsedStep === "number" ? user.mfaLastUsedStep : null;
    if (detail.ok && detail.matchedStep !== null) {
      // Replay protection: reject a TOTP code for the same or earlier time step.
      if (lastStep === null || detail.matchedStep > lastStep) {
        verifiedBy = "totp";
        usedStep = detail.matchedStep;
      }
    }
  }

  if (!verifiedBy) {
    const hashes = parseRecoveryCodeHashes(user.mfaRecoveryCodesHash);
    const recovery = verifyAndConsumeRecoveryCode(hashes, code);
    if (recovery.ok) {
      verifiedBy = "recovery";
      updatedRecoveryHashes = recovery.remainingHashes;
    }
  }

  if (!verifiedBy) {
    const current = entry && now < entry.reset ? entry : { count: 0, reset: now + WINDOW_MS, locked: false, lockUntil: 0 };
    current.count += 1;
    if (current.count >= MAX_ATTEMPTS) {
      current.locked = true;
      current.lockUntil = now + LOCK_MS;
    }
    attempts.set(key, current);
    try {
      await db.auditLog.create({
        data: {
          actorId: user.id,
          action: "auth.mfa_challenge_failed",
          resource: "user",
          resourceId: user.id,
          meta: JSON.stringify({ attempt: current.count }),
          ipHash: ipHash(req),
        },
      });
    } catch {}
    return fail("Invalid MFA code.", ["mfa_invalid"], 401);
  }

  // Successful MFA verification — create the real admin session.
  attempts.delete(key);
  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);
  const issued = await db.$transaction(async (tx) => {
    const changed = await tx.user.updateMany({
      where: {
        id: user.id,
        role: user.role,
        status: "active",
        ...(usedStep !== null
          ? { OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: usedStep } }] }
          : {}),
        ...(updatedRecoveryHashes !== null
          ? { mfaRecoveryCodesHash: user.mfaRecoveryCodesHash }
          : {}),
      },
      data: {
        ...(usedStep !== null ? { mfaLastUsedStep: usedStep } : {}),
        ...(updatedRecoveryHashes !== null ? { mfaRecoveryCodesHash: serializeRecoveryCodeHashes(updatedRecoveryHashes) } : {}),
      },
    });
    if (changed.count !== 1) return false;
    await tx.adminSession.create({ data: { id: sessionId, userId: user.id, expiresAt } });
    return true;
  });
  if (!issued) return fail("MFA verification could not be completed.", ["mfa_session_failed"], 401);

  const token = await createToken(user.id, role, {
    email: user.email,
    name: user.name,
    sessionId,
    sessionVersion: user.sessionVersion ?? undefined,
  });
  await setSessionCookie(token);

  try {
    await db.auditLog.create({
      data: {
        actorId: user.id,
        action: verifiedBy === "recovery" ? "auth.mfa_recovery_used" : "auth.mfa_verified",
        resource: "user",
        resourceId: user.id,
        meta: JSON.stringify({ role, method: verifiedBy }),
        ipHash: ipHash(req),
      },
    });
  } catch {}

  const res = ok(
    {
      user: { id: user.id, email: user.email, name: user.name, role },
      expiresAt: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
      mfaVerified: true,
    },
    "MFA verified. Signed in.",
  );
  clearMfaChallengeCookie(res);
  return res;
}
