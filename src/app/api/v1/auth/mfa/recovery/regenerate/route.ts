import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, verifyPasswordWithDummy } from "@/lib/auth";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import {
  decryptTotpSecret,
  generateRecoveryCodes,
  hashRecoveryCodes,
  serializeRecoveryCodeHashes,
  verifyTotpDetailed,
} from "@/lib/auth/mfa";
import { isMfaPrivilegedRole } from "@/lib/auth/mfa-policy";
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
  code: z.string().trim().min(6).max(16),
});

const attempts = new BoundedRateLimitMap(5000);
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  if (!isMfaPrivilegedRole(auth.user.role)) {
    return mfaFail("Only SUPER_ADMIN and OWNER accounts can manage MFA.", ["forbidden"], 403);
  }

  const gate = await checkMfaAttemptGate({
    store: attempts,
    scope: "mfa-recovery-regen",
    userId: auth.user.userId,
    req,
    pairLimit: 10,
    accountLimit: 15,
    windowMs: WINDOW_MS,
    unavailableMessage: "MFA recovery regeneration is temporarily unavailable.",
  });
  if (!gate.allowed) return gate.response;

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return mfaFail("Password and current MFA code are required.", ["invalid_request"], 422);

  const user = await db.user.findUnique({
    where: { id: auth.user.userId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      passwordHash: true,
      mfaEnabled: true,
      mfaSecretEncrypted: true,
      mfaLastUsedStep: true,
    },
  });
  if (!user || user.status !== "active" || !isMfaPrivilegedRole(user.role) || !user.mfaEnabled) {
    return mfaFail("MFA recovery regeneration is not available.", ["forbidden"], 403);
  }

  const passwordOk = await verifyPasswordWithDummy(parsed.data.password, user.passwordHash);
  if (!passwordOk) {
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

  if (!user.mfaSecretEncrypted) {
    return mfaFail("MFA configuration unavailable. Contact an administrator.", ["mfa_unavailable"], 503);
  }
  let secret: string;
  try {
    secret = decryptTotpSecret(user.mfaSecretEncrypted);
  } catch {
    return mfaFail("MFA configuration unavailable. Contact an administrator.", ["mfa_unavailable"], 503);
  }

  const detail = verifyTotpDetailed(secret, parsed.data.code);
  const lastStep = typeof user.mfaLastUsedStep === "number" ? user.mfaLastUsedStep : null;
  const totpOk = detail.ok && detail.matchedStep !== null && (lastStep === null || detail.matchedStep > lastStep);
  if (!totpOk || detail.matchedStep === null) {
    recordMfaFailure({
      store: attempts,
      pairKey: gate.pairKey,
      acctKey: gate.acctKey,
      pairMax: 5,
      acctMax: 10,
      windowMs: 10 * 60_000,
      lockMs: LOCK_MS,
    });
    return mfaFail("Invalid MFA code.", ["mfa_invalid"], 401);
  }
  attempts.delete(gate.pairKey);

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
        ipHash: auditIpHash(req),
      },
    });
  } catch {}

  return mfaOk({ recoveryCodes }, "Recovery codes regenerated. Save them now; old codes no longer work.");
}
