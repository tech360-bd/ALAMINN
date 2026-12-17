import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, verifyPasswordWithDummy } from "@/lib/auth";
import {
  buildOtpAuthUri,
  encryptMfaSecret,
  generateMfaSecret,
  getMfaRecord,
  MfaCorruptError,
} from "@/lib/auth/mfa";
import { isMfaPrivilegedRole } from "@/lib/auth/mfa-policy";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import {
  auditIpHash,
  checkMfaAttemptGate,
  mfaFail,
  mfaOk,
  recordMfaFailure,
} from "@/lib/auth/mfa-route-helpers";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  password: z.string().min(1).max(200),
});

const attempts = new BoundedRateLimitMap(5000);
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  if (!isMfaPrivilegedRole(auth.user.role)) {
    return mfaFail("Only SUPER_ADMIN and OWNER accounts can configure MFA.", ["forbidden"], 403);
  }

  const gate = await checkMfaAttemptGate({
    store: attempts,
    scope: "mfa-setup",
    userId: auth.user.userId,
    req,
    pairLimit: 10,
    accountLimit: 15,
    windowMs: WINDOW_MS,
    unavailableMessage: "MFA setup is temporarily unavailable.",
  });
  if (!gate.allowed) return gate.response;

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return mfaFail("Password is required for MFA enrollment.", ["password_required"], 422);

  const user = await db.user.findUnique({
    where: { id: auth.user.userId },
    select: { id: true, email: true, role: true, status: true, passwordHash: true, mfaEnabled: true },
  });
  if (!user || user.status !== "active" || !isMfaPrivilegedRole(user.role)) {
    return mfaFail("Account is not eligible for MFA enrollment.", ["forbidden"], 403);
  }

  let legacyEnabled = false;
  try {
    if (typeof (db as { setting?: { findUnique?: unknown } }).setting?.findUnique === "function") {
      legacyEnabled = Boolean((await getMfaRecord("admin", user.id))?.enabled);
    }
  } catch (err) {
    if (err instanceof MfaCorruptError) {
      return mfaFail("MFA configuration unavailable. Contact an administrator.", ["mfa_unavailable"], 503);
    }
    throw err;
  }

  if (user.mfaEnabled || legacyEnabled) {
    return mfaFail(
      "MFA is already enabled. Disable MFA with current password + MFA code before re-enrolling.",
      ["mfa_already_enabled"],
      409,
    );
  }

  const valid = await verifyPasswordWithDummy(parsed.data.password, user.passwordHash);
  if (!valid) {
    recordMfaFailure({
      store: attempts,
      pairKey: gate.pairKey,
      acctKey: gate.acctKey,
      pairMax: 5,
      acctMax: 10,
      windowMs: WINDOW_MS,
      lockMs: LOCK_MS,
    });
    return mfaFail("Password verification failed.", ["invalid_password"], 401);
  }
  attempts.delete(gate.pairKey);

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
        ipHash: auditIpHash(req),
      },
    });
  } catch {}

  const otpauthUri = buildOtpAuthUri(secret, user.email);
  return mfaOk(
    {
      otpauthUri,
      secret,
      issuer: "ALAMINN",
      account: user.email,
      digits: 6,
      period: 30,
      mfaEnabled: user.mfaEnabled,
    },
    "MFA enrollment started. Confirm with a valid authenticator code.",
  );
}
