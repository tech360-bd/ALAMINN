import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/session";
import { clientIp, rateLimit } from "@/lib/auth/ratelimit";
import { generateRecoveryCodes, getMfaRecord, hashRecoveryCode, saveMfaRecord } from "@/lib/auth/mfa";
import { resolveMfaKind } from "@/app/api/auth/mfa/setup/route";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/mfa/recovery — rotate one-time recovery codes.
 * Session required; old codes stop working immediately. New codes are
 * returned exactly once (only hashes are stored).
 */
export async function POST(req: NextRequest) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const ip = clientIp(req);
  const rl = rateLimit({ key: `mfa-recovery-rotate:${ip}:${session.accountId}`, limit: 3, windowMs: 60 * 60_000 });
  if (!rl.ok) return NextResponse.json({ error: "Too many rotation attempts. Try again later." }, { status: 429 });

  const kind = await resolveMfaKind(session.accountId);
  if (!kind) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  const record = await getMfaRecord(kind, session.accountId);
  if (!record) return NextResponse.json({ error: "Start MFA setup first" }, { status: 400 });

  const recoveryCodes = generateRecoveryCodes(8);
  await saveMfaRecord(kind, session.accountId, { ...record, recoveryHashes: recoveryCodes.map(hashRecoveryCode) });
  await db.uciAuditLog
    .create({
      data: {
        actor: session.email,
        action: "auth.mfa_recovery_rotated",
        entity: "Mfa",
        entityId: session.accountId,
        detail: JSON.stringify({ kind, ip }),
      },
    })
    .catch(() => {});
  return NextResponse.json({ recoveryCodes });
}
