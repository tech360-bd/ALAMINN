import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/session";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { decryptTotpSecret, getMfaRecord, saveMfaRecord, verifyTotp } from "@/lib/auth/mfa";
import { resolveMfaKind } from "@/app/api/auth/mfa/setup/route";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ code: z.string().min(6).max(8) });

/** POST /api/auth/mfa/enable — confirm a TOTP code to activate MFA for the signed-in account. */
export async function POST(req: NextRequest) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "A 6-digit code is required" }, { status: 400 });

  const kind = await resolveMfaKind(session.accountId);
  if (!kind) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  const record = await getMfaRecord(kind, session.accountId);
  if (!record) return NextResponse.json({ error: "Start MFA setup first" }, { status: 400 });

  const counter = verifyTotp(decryptTotpSecret(record.enc), parsed.data.code);
  if (counter === null || counter <= record.lastCounter) {
    return NextResponse.json({ error: "Invalid or already-used code" }, { status: 400 });
  }
  await saveMfaRecord(kind, session.accountId, {
    enc: record.enc,
    enabled: true,
    lastCounter: counter,
    recoveryHashes: record.recoveryHashes ?? [],
  });
  await db.uciAuditLog
    .create({
      data: { actor: session.email, action: "auth.mfa_enabled", entity: "Mfa", entityId: session.accountId, detail: JSON.stringify({ kind }) },
    })
    .catch(() => {});
  return NextResponse.json({ ok: true, mfaEnabled: true });
}
