import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "crypto";
import { db } from "@/lib/db";
import { requireAuth, verifyPasswordWithDummy } from "@/lib/auth";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import { clientIp } from "@/lib/auth/ratelimit";
import { consumeCriticalRateLimit, isDistributedRateLimitEnabled } from "@/lib/security/rate-limit-distributed";
import {
  decryptMfaSecret,
  generateRecoveryCodes,
  hashRecoveryCodes,
  serializeRecoveryCodeHashes,
  verifyTotpDetailed,
} from "@/lib/auth/mfa";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  password: z.string().min(1).max(200),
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
  if (auth.user.role !== "SUPER_ADMIN") return fail("Only SUPER_ADMIN accounts can manage MFA.", ["forbidden"], 403);

  const rlKey = `mfa-recovery-regen:${auth.user.userId}:${ipHash(req)}`;
  const now = Date.now();
  const entry = attempts.get(rlKey);
  if (entry?.locked && typeof entry.lockUntil === "number" && now < entry.lockUntil) {
    return fail("Too many attempts. Try again later.", ["rate_limited"], 429);
  }
  if (isDistributedRateLimitEnabled()) {
    const distributed = await consumeCriticalRateLimit({ key: `mfa-recovery-regen:${auth.user.userId}:${ipHash(req)}`, limit: 10, windowMs: 15 * 60_000 });
    if (!distributed.allowed) {
      return fail(distributed.degraded ? "MFA recovery regeneration is temporarily unavailable." : "Too many attempts. Try again later.", [distributed.degraded ? "rate_limit_backend_unavailable" : "rate_limited"], distributed.degraded ? 503 : 429);
    }
  }

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return fail("Password and current MFA code are required.", ["invalid_request"], 422);

  const user = await db.user.findUnique({
    where: { id: auth.user.userId },
    select: { id: true, email: true, role: true, status: true, passwordHash: true, mfaEnabled: true, mfaSecretEncrypted: true, mfaLastUsedStep: true },
  });
  if (!user || user.status !== "active" || user.role !== "SUPER_ADMIN" || !user.mfaEnabled) {
    return fail("MFA recovery regeneration is not available.", ["forbidden"], 403);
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
  const detail = secret ? verifyTotpDetailed(secret, parsed.data.code) : { ok: false, matchedStep: null };
  const lastStep = typeof user.mfaLastUsedStep === "number" ? user.mfaLastUsedStep : null;
  const totpOk = detail.ok && detail.matchedStep !== null && (lastStep === null || detail.matchedStep > lastStep);
  if (!totpOk) {
    const current = entry && now < entry.reset ? entry : { count: 0, reset: now + 10 * 60_000, locked: false, lockUntil: 0 };
    current.count += 1;
    if (current.count >= 5) { current.locked = true; current.lockUntil = now + 15 * 60_000; }
    attempts.set(rlKey, current);
    return fail("Invalid MFA code.", ["mfa_invalid"], 401);
  }
  attempts.delete(rlKey);

  const recoveryCodes = generateRecoveryCodes();
  await db.user.update({
    where: { id: user.id },
    data: {
      mfaRecoveryCodesHash: serializeRecoveryCodeHashes(hashRecoveryCodes(recoveryCodes)),
      mfaLastUsedStep: detail.matchedStep,
    },
  });

  try {
    await db.auditLog.create({
      data: {
        actorId: user.id,
        action: "auth.mfa_recovery_rotated",
        resource: "user",
        resourceId: user.id,
        meta: JSON.stringify({ role: user.role, recoveryCodesIssued: recoveryCodes.length }),
        ipHash: ipHash(req),
      },
    });
  } catch {}

  return ok({ recoveryCodes }, "Recovery codes regenerated. Save them now; old codes no longer work.");
}
