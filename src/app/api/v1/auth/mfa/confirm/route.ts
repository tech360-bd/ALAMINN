import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { z } from "zod";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { createToken, requireAuth, setSessionCookie, TOKEN_TTL_SECONDS } from "@/lib/auth";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import {
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  getMfaRecord,
  hashRecoveryCodes,
  MfaCorruptError,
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
  code: z.string().trim().min(6).max(16),
});

const attempts = new BoundedRateLimitMap(5000);
const WINDOW_MS = 10 * 60_000;
const LOCK_MS = 15 * 60_000;

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  if (!isMfaPrivilegedRole(auth.user.role)) {
    return mfaFail("Only SUPER_ADMIN and OWNER accounts can configure MFA.", ["forbidden"], 403);
  }

  const gate = await checkMfaAttemptGate({
    store: attempts,
    scope: "mfa-confirm",
    userId: auth.user.userId,
    req,
    pairLimit: 10,
    accountLimit: 15,
    windowMs: WINDOW_MS,
    unavailableMessage: "MFA confirmation is temporarily unavailable.",
  });
  if (!gate.allowed) return gate.response;

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return mfaFail("A valid 6-digit MFA code is required.", ["mfa_code_required"], 422);

  const user = await db.user.findUnique({
    where: { id: auth.user.userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      status: true,
      sessionVersion: true,
      mfaPendingSecretEncrypted: true,
      mfaEnabled: true,
    },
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

  const pendingSecret = decryptMfaSecret(user.mfaPendingSecretEncrypted);
  if (!pendingSecret) {
    return mfaFail("No MFA enrollment is pending. Start setup first.", ["mfa_setup_required"], 400);
  }

  const detail = verifyTotpDetailed(pendingSecret, parsed.data.code);
  if (!detail.ok) {
    recordMfaFailure({
      store: attempts,
      pairKey: gate.pairKey,
      acctKey: gate.acctKey,
      pairMax: 5,
      acctMax: 10,
      windowMs: WINDOW_MS,
      lockMs: LOCK_MS,
    });
    return mfaFail("Invalid MFA code.", ["mfa_invalid"], 401);
  }
  attempts.delete(gate.pairKey);

  const recoveryCodes = generateRecoveryCodes();
  const recoveryHashes = hashRecoveryCodes(recoveryCodes);
  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);

  const nextSessionVersion = (user.sessionVersion ?? 1) + 1;
  await db.$transaction(async (tx) => {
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
    if (tx.setting?.deleteMany) {
      await tx.setting.deleteMany({
        where: {
          key: { in: [`mfa_totp:admin:${user.id}`, `mfa_totp_pending:admin:${user.id}`] },
        },
      });
    }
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
        ipHash: auditIpHash(req),
      },
    });
  } catch { /* audit logging is best-effort */ }

  return mfaOk(
    {
      mfaEnabled: true,
      recoveryCodes,
      sessionRotated: true,
    },
    "MFA enabled. Save these recovery codes now; they will not be shown again.",
  );
}
