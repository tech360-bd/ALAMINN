import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash, randomUUID } from "crypto";
import { db } from "@/lib/db";
import { createToken, requireAuth, setSessionCookie, TOKEN_TTL_SECONDS } from "@/lib/auth";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import { clientIp } from "@/lib/auth/ratelimit";
import { consumeCriticalRateLimit, isDistributedRateLimitEnabled } from "@/lib/security/rate-limit-distributed";
import {
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  hashRecoveryCodes,
  serializeRecoveryCodeHashes,
  verifyTotpDetailed,
} from "@/lib/auth/mfa";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  code: z.string().trim().min(6).max(16),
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

  const rlKey = `mfa-confirm:${auth.user.userId}:${ipHash(req)}`;
  const now = Date.now();
  const entry = attempts.get(rlKey);
  if (entry?.locked && typeof entry.lockUntil === "number" && now < entry.lockUntil) {
    return fail("Too many MFA confirmation attempts. Try again later.", ["rate_limited"], 429);
  }
  if (isDistributedRateLimitEnabled()) {
    const distributed = await consumeCriticalRateLimit({ key: `mfa-confirm:${auth.user.userId}:${ipHash(req)}`, limit: 10, windowMs: 10 * 60_000 });
    if (!distributed.allowed) {
      return fail(distributed.degraded ? "MFA confirmation is temporarily unavailable." : "Too many MFA confirmation attempts. Try again later.", [distributed.degraded ? "rate_limit_backend_unavailable" : "rate_limited"], distributed.degraded ? 503 : 429);
    }
  }

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return fail("A valid 6-digit MFA code is required.", ["mfa_code_required"], 422);

  const user = await db.user.findUnique({
    where: { id: auth.user.userId },
    select: { id: true, email: true, name: true, role: true, status: true, sessionVersion: true, mfaPendingSecretEncrypted: true, mfaEnabled: true },
  });
  if (!user || user.status !== "active" || user.role !== "SUPER_ADMIN") {
    return fail("Account is not eligible for MFA enrollment.", ["forbidden"], 403);
  }
  if (user.mfaEnabled) {
    return fail("MFA is already enabled. Disable MFA with current password + MFA code before re-enrolling.", ["mfa_already_enabled"], 409);
  }

  const pendingSecret = decryptMfaSecret(user.mfaPendingSecretEncrypted);
  if (!pendingSecret) {
    return fail("No MFA enrollment is pending. Start setup first.", ["mfa_setup_required"], 400);
  }

  const detail = verifyTotpDetailed(pendingSecret, parsed.data.code);
  if (!detail.ok) {
    const current = entry && now < entry.reset ? entry : { count: 0, reset: now + 10 * 60_000, locked: false, lockUntil: 0 };
    current.count += 1;
    if (current.count >= 5) { current.locked = true; current.lockUntil = now + 15 * 60_000; }
    attempts.set(rlKey, current);
    return fail("Invalid MFA code.", ["mfa_invalid"], 401);
  }
  attempts.delete(rlKey);

  const recoveryCodes = generateRecoveryCodes();
  const recoveryHashes = hashRecoveryCodes(recoveryCodes);
  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);

  const nextSessionVersion = (user.sessionVersion ?? 1) + 1;
  await db.$transaction(async (tx) => {
    // Revoke existing sessions on security-sensitive MFA enablement.
    await tx.adminSession.deleteMany({ where: { userId: user.id } });
    await tx.user.update({
      where: { id: user.id },
      data: {
        mfaEnabled: true,
        mfaSecretEncrypted: encryptMfaSecret(pendingSecret),
        mfaPendingSecretEncrypted: null,
        mfaRecoveryCodesHash: serializeRecoveryCodeHashes(recoveryHashes),
        mfaEnrolledAt: new Date(),
        mfaLastUsedStep: detail.matchedStep,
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
        action: "auth.mfa_enrolled",
        resource: "user",
        resourceId: user.id,
        meta: JSON.stringify({ role: user.role, recoveryCodesIssued: recoveryCodes.length }),
        ipHash: ipHash(req),
      },
    });
  } catch {}

  return ok({
    mfaEnabled: true,
    recoveryCodes,
    sessionRotated: true,
  }, "MFA enabled. Save these recovery codes now; they will not be shown again.");
}
