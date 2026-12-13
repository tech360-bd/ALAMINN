import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/session";
import { clientIp, rateLimit } from "@/lib/auth/ratelimit";
import {
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  otpauthUrl,
  saveMfaRecord,
  type MfaKind,
} from "@/lib/auth/mfa";

export const dynamic = "force-dynamic";

/** Resolve whether the signed-in account is a StaffAccount or an admin User. */
export async function resolveMfaKind(accountId: string): Promise<MfaKind | null> {
  const staff = await db.staffAccount.findUnique({ where: { id: accountId }, select: { id: true } });
  if (staff) return "staff";
  const admin = await db.user.findUnique({ where: { id: accountId }, select: { id: true } });
  return admin ? "admin" : null;
}

/**
 * POST /api/auth/mfa/setup — start TOTP enrollment for the signed-in account.
 * Returns the secret + otpauth URL once; stored encrypted, enabled=false
 * until POST /api/auth/mfa/enable confirms a valid code.
 */
export async function POST(req: NextRequest) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const ip = clientIp(req);
  const rl = rateLimit({ key: `mfa-setup:${ip}:${session.accountId}`, limit: 5, windowMs: 60 * 60_000 });
  if (!rl.ok) return NextResponse.json({ error: "Too many enrollment attempts. Try again later." }, { status: 429 });

  const kind = await resolveMfaKind(session.accountId);
  if (!kind) return NextResponse.json({ error: "Account not found" }, { status: 404 });

  const secret = generateTotpSecret();
  const recoveryCodes = generateRecoveryCodes(8);
  await saveMfaRecord(kind, session.accountId, {
    enc: encryptTotpSecret(secret),
    enabled: false,
    lastCounter: -1,
    recoveryHashes: recoveryCodes.map(hashRecoveryCode),
  });
  await db.uciAuditLog
    .create({
      data: {
        actor: session.email,
        action: "auth.mfa_setup_started",
        entity: "Mfa",
        entityId: session.accountId,
        detail: JSON.stringify({ kind, ip }),
      },
    })
    .catch(() => {});

  // recoveryCodes are shown exactly once here; only their hashes are stored.
  return NextResponse.json({ secret, otpauthUrl: otpauthUrl(session.email, secret), kind, recoveryCodes });
}
