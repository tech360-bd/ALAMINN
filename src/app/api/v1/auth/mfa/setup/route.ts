import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, verifyPasswordWithDummy } from "@/lib/auth";
import { buildOtpAuthUri, encryptMfaSecret, generateMfaSecret } from "@/lib/auth/mfa";
import { createHash } from "crypto";
import { clientIp } from "@/lib/auth/ratelimit";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import { consumeCriticalRateLimit, isDistributedRateLimitEnabled } from "@/lib/security/rate-limit-distributed";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  password: z.string().min(1).max(200),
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

  const rlKey = `mfa-setup:${auth.user.userId}:${ipHash(req)}`;
  const now = Date.now();
  const entry = attempts.get(rlKey);
  if (entry?.locked && typeof entry.lockUntil === "number" && now < entry.lockUntil) {
    return fail("Too many MFA setup attempts. Try again later.", ["rate_limited"], 429);
  }
  if (isDistributedRateLimitEnabled()) {
    const distributed = await consumeCriticalRateLimit({ key: `mfa-setup:${auth.user.userId}:${ipHash(req)}`, limit: 10, windowMs: 15 * 60_000 });
    if (!distributed.allowed) {
      return fail(distributed.degraded ? "MFA setup is temporarily unavailable." : "Too many MFA setup attempts. Try again later.", [distributed.degraded ? "rate_limit_backend_unavailable" : "rate_limited"], distributed.degraded ? 503 : 429);
    }
  }

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return fail("Password is required for MFA enrollment.", ["password_required"], 422);

  const user = await db.user.findUnique({
    where: { id: auth.user.userId },
    select: { id: true, email: true, role: true, status: true, passwordHash: true, mfaEnabled: true },
  });
  if (!user || user.status !== "active" || user.role !== "SUPER_ADMIN") {
    return fail("Account is not eligible for MFA enrollment.", ["forbidden"], 403);
  }
  if (user.mfaEnabled) {
    return fail("MFA is already enabled. Disable MFA with current password + MFA code before re-enrolling.", ["mfa_already_enabled"], 409);
  }

  const valid = await verifyPasswordWithDummy(parsed.data.password, user.passwordHash);
  if (!valid) {
    const current = entry && now < entry.reset ? entry : { count: 0, reset: now + 15 * 60_000, locked: false, lockUntil: 0 };
    current.count += 1;
    if (current.count >= 5) { current.locked = true; current.lockUntil = now + 15 * 60_000; }
    attempts.set(rlKey, current);
    return fail("Password verification failed.", ["invalid_password"], 401);
  }
  attempts.delete(rlKey);

  const secret = generateMfaSecret();
  const encrypted = encryptMfaSecret(secret);
  await db.user.update({
    where: { id: user.id },
    data: { mfaPendingSecretEncrypted: encrypted },
  });

  try {
    await db.auditLog.create({
      data: {
        actorId: user.id,
        action: "auth.mfa_enrollment_started",
        resource: "user",
        resourceId: user.id,
        meta: JSON.stringify({ role: user.role }),
        ipHash: ipHash(req),
      },
    });
  } catch {}

  const otpauthUri = buildOtpAuthUri(secret, user.email);
  return ok({
    otpauthUri,
    secret,
    issuer: "ALAMINN",
    account: user.email,
    digits: 6,
    period: 30,
    mfaEnabled: user.mfaEnabled,
  }, "MFA enrollment started. Confirm with a valid authenticator code.");
}
