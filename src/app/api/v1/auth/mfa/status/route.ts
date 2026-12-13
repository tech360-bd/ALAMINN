import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { parseRecoveryCodeHashes } from "@/lib/auth/mfa";
import { getSuperAdminMfaPolicy } from "@/lib/auth/mfa-policy";

export const dynamic = "force-dynamic";

function ok(data: unknown, message = "OK") {
  return NextResponse.json({ success: true, message, data, meta: {}, errors: [] });
}
function fail(message: string, errors: string[], status = 400) {
  return NextResponse.json({ success: false, message, error: message, data: null, meta: {}, errors }, { status });
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  if (auth.user.role !== "SUPER_ADMIN") {
    return fail("Only SUPER_ADMIN accounts can view MFA settings.", ["forbidden"], 403);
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
  if (!user || user.status !== "active" || user.role !== "SUPER_ADMIN") {
    return fail("Account is not eligible.", ["forbidden"], 403);
  }

  const recoveryCodesRemaining = parseRecoveryCodeHashes(user.mfaRecoveryCodesHash).length;
  const policy = getSuperAdminMfaPolicy();
  return ok({
    email: user.email,
    role: user.role,
    mfaEnabled: Boolean(user.mfaEnabled),
    mfaEnrolledAt: user.mfaEnrolledAt ? user.mfaEnrolledAt.toISOString() : null,
    pendingEnrollment: Boolean(user.mfaPendingSecretEncrypted),
    recoveryCodesRemaining,
    policy,
  });
}
