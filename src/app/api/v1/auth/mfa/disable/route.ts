import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash, randomUUID } from "crypto";
import { db } from "@/lib/db";
import { createToken, requireAuth, setSessionCookie, TOKEN_TTL_SECONDS, verifyPasswordWithDummy } from "@/lib/auth";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import { clientIp } from "@/lib/auth/ratelimit";
import { consumeCriticalRateLimit, isDistributedRateLimitEnabled } from "@/lib/security/rate-limit-distributed";
import {
  decryptMfaSecret,
  parseRecoveryCodeHashes,
  serializeRecoveryCodeHashes,
  verifyAndConsumeRecoveryCode,
  verifyTotpDetailed,
} from "@/lib/auth/mfa";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  password: z.string().min(1).max(200),
  code: z.string().trim().min(6).max(64),
});

function ok(data: unknown, message = "OK") {
  return NextResponse.json({ success: true, message, data, meta: {}, errors: [] });
}
function fail(message: string, errors: string[], status = 400) {
  return NextResponse.json({ success: false, message, error: message, data: null, meta: {}, errors }, { status });
}

const attempts = new BoundedRateLimitMap(5000);
function ipHash(req: NextRequest) {
  return createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 16);
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  if (auth.user.role !== "SUPER_ADMIN") {
    return fail("Only SUPER_ADMIN accounts can configure MFA.", ["forbidden"], 403);
  }

  const rlKey = `mfa-disable:${auth.user.userId}:${ipHash(req)}`;
  const now = Date.now();
  const entry = attempts.get(rlKey);
  if (entry?.locked && typeof entry.lockUntil === "number" && now < entry.lockUntil) {
    return fail("Too many MFA disable attempts. Try again later.", ["rate_limited"], 429);
  }
  if (isDistributedRateLimitEnabled()) {
    const distributed = await consumeCriticalRateLimit({ key: `mfa-disable:${auth.user.userId}:${ipHash(req)}`, limit: 10, windowMs: 15 * 60_000 });
    if (!distributed.allowed) {
      return fail(distributed.degraded ? "MFA disable is temporarily unavailable." : "Too many MFA disable attempts. Try again later.", [distributed.degraded ? "rate_limit_backend_unavailable" : "rate_limited"], distributed.degraded ? 503 : 429);
    }
  }

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) {
    return fail("Password and current MFA code are required to disable MFA.", ["invalid_request"], 422);
  }

  const user = await db.user.findUnique({
    where: { id: auth.user.userId },
    select: {
      id: true, email: true, name: true, role: true, status: true, sessionVersion: true,
      passwordHash: true, mfaEnabled: true, mfaSecretEncrypted: true, mfaRecoveryCodesHash: true, mfaLastUsedStep: true,
    },
  });
  if (!user || user.status !== "active" || user.role !== "SUPER_ADMIN") {
    return fail("Account is not eligible.", ["forbidden"], 403);
  }
  if (!user.mfaEnabled) {
    return fail("MFA is not enabled.", ["mfa_not_enabled"], 400);
  }

  const passwordOk = await verifyPasswordWithDummy(parsed.data.password, user.passwordHash);
  if (!passwordOk) {
    const current = entry && now < entry.reset ? entry : { count: 0, reset: now + 15 * 60_000, locked: false, lockUntil: 0 };
    current.count += 1;
    if (current.count >= 5) { current.locked = true; current.lockUntil = now + 15 * 60_000; }
    attempts.set(rlKey, current);
    return fail("Password verification failed.", ["invalid_password"], 401);
  }

  const secret = decryptMfaSecret(user.mfaSecretEncrypted);
  let verifiedBy: "totp" | "recovery" | null = null;
  let updatedRecoveryHashes: string[] | null = null;
  if (secret) {
    const detail = verifyTotpDetailed(secret, parsed.data.code);
    const lastStep = typeof user.mfaLastUsedStep === "number" ? user.mfaLastUsedStep : null;
    if (detail.ok && detail.matchedStep !== null && (lastStep === null || detail.matchedStep > lastStep)) {
      verifiedBy = "totp";
    }
  }
  if (!verifiedBy) {
    const recovery = verifyAndConsumeRecoveryCode(parseRecoveryCodeHashes(user.mfaRecoveryCodesHash), parsed.data.code);
    if (recovery.ok) {
      verifiedBy = "recovery";
      updatedRecoveryHashes = recovery.remainingHashes;
    }
  }
  if (!verifiedBy) {
    const current = entry && now < entry.reset ? entry : { count: 0, reset: now + 10 * 60_000, locked: false, lockUntil: 0 };
    current.count += 1;
    if (current.count >= 5) { current.locked = true; current.lockUntil = now + 15 * 60_000; }
    attempts.set(rlKey, current);
    return fail("Invalid MFA code.", ["mfa_invalid"], 401);
  }
  attempts.delete(rlKey);

  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);
  const nextSessionVersion = (user.sessionVersion ?? 1) + 1;
  await db.$transaction(async (tx) => {
    await tx.adminSession.deleteMany({ where: { userId: user.id } });
    await tx.user.update({
      where: { id: user.id },
      data: {
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        mfaPendingSecretEncrypted: null,
        mfaRecoveryCodesHash: updatedRecoveryHashes ? serializeRecoveryCodeHashes(updatedRecoveryHashes) : null,
        mfaEnrolledAt: null,
        mfaLastUsedStep: null,
        sessionVersion: nextSessionVersion,
      },
    });
    await tx.adminSession.create({ data: { id: sessionId, userId: user.id, expiresAt } });
  });

  const token = await createToken(user.id, user.role, {
    email: user.email,
    name: user.name,
    sessionId,
    sessionVersion: nextSessionVersion,
  });
  await setSessionCookie(token);

  try {
    await db.auditLog.create({
      data: {
        actorId: user.id,
        action: "auth.mfa_disabled",
        resource: "user",
        resourceId: user.id,
        meta: JSON.stringify({ role: user.role, method: verifiedBy }),
        ipHash: ipHash(req),
      },
    });
  } catch {}

  return ok({ mfaEnabled: false, sessionRotated: true }, "MFA disabled. Sessions were rotated.");
}
