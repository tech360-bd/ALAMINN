import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { getMfaRecord, MfaCorruptError, parseRecoveryCodeHashes } from "@/lib/auth/mfa";
import { getSuperAdminMfaPolicy, isMfaPrivilegedRole } from "@/lib/auth/mfa-policy";
import { mfaFail, mfaOk } from "@/lib/auth/mfa-route-helpers";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  if (!isMfaPrivilegedRole(auth.user.role)) {
    return mfaFail("Only SUPER_ADMIN and OWNER accounts can view MFA settings.", ["forbidden"], 403);
  }

  const user = await db.user.findUnique({
    where: { id: auth.user.userId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      mfaEnabled: true,
      mfaEnrolledAt: true,
      mfaPendingSecretEncrypted: true,
      mfaRecoveryCodesHash: true,
      mfaLastUsedStep: true,
    },
  });
  if (!user || user.status !== "active" || !isMfaPrivilegedRole(user.role)) {
    return mfaFail("Account is not eligible.", ["forbidden"], 403);
  }

  let legacyEnabled = false;
  try {
    if (typeof (db as { setting?: { findUnique?: unknown } }).setting?.findUnique === "function") {
      const legacy = await getMfaRecord("admin", user.id);
      legacyEnabled = Boolean(legacy?.enabled);
    }
  } catch (err) {
    if (err instanceof MfaCorruptError) {
      return mfaFail("MFA configuration unavailable. Contact an administrator.", ["mfa_unavailable"], 503);
    }
    throw err;
  }

  const recoveryCodesRemaining = parseRecoveryCodeHashes(user.mfaRecoveryCodesHash).length;
  const policy = getSuperAdminMfaPolicy();
  return mfaOk({
    email: user.email,
    role: user.role,
    mfaEnabled: Boolean(user.mfaEnabled || legacyEnabled),
    mfaEnrolledAt: user.mfaEnrolledAt ? user.mfaEnrolledAt.toISOString() : null,
    pendingEnrollment: Boolean(user.mfaPendingSecretEncrypted),
    recoveryCodesRemaining,
    legacyMigrationPending: Boolean(!user.mfaEnabled && legacyEnabled),
    policy,
  });
}
