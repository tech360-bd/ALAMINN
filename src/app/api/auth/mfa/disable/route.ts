import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/session";
import { verifyPasswordWithDummy } from "@/lib/auth/password";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { clientIp, rateLimit, rateLimitKey } from "@/lib/auth/ratelimit";
import { clearMfaRecord } from "@/lib/auth/mfa";
import { resolveMfaKind } from "@/app/api/auth/mfa/setup/route";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ password: z.string().min(1).max(200) });

/** POST /api/auth/mfa/disable — disable MFA for the signed-in account (password re-verified). */
export async function POST(req: NextRequest) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const ip = clientIp(req);
  const rlKey = rateLimitKey(req);
  const ipRl = rateLimit({ key: `mfa-disable:ip:${rlKey}`, limit: 15, windowMs: 60 * 60_000 });
  const acctRl = rateLimit({ key: `mfa-disable:acct:${session.accountId}`, limit: 5, windowMs: 60 * 60_000 });
  if (!ipRl.ok || !acctRl.ok) {
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  }
  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Password is required" }, { status: 400 });

  const kind = await resolveMfaKind(session.accountId);
  if (!kind) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  if (kind === "admin") {
    return NextResponse.json(
      { error: "Admin accounts must disable MFA via /api/v1/auth/mfa/disable with password and MFA verification." },
      { status: 403 },
    );
  }

  const passwordHash =
    kind === "staff"
      ? (await db.staffAccount.findUnique({ where: { id: session.accountId }, select: { passwordHash: true } }))?.passwordHash
      : (await db.user.findUnique({ where: { id: session.accountId }, select: { passwordHash: true } }))?.passwordHash;
  const ok = await verifyPasswordWithDummy(parsed.data.password, passwordHash).catch(() => false);
  if (!ok) return NextResponse.json({ error: "Password is incorrect" }, { status: 401 });

  // Fail closed: do NOT disable MFA unless every other session is revoked.
  try {
    if (kind === "staff") {
      await db.staffSession.deleteMany({
        where: { accountId: session.accountId, id: { not: session.sessionId } },
      });
    } else {
      await db.adminSession.deleteMany({
        where: { userId: session.accountId, id: { not: session.sessionId } },
      });
    }
  } catch {
    return NextResponse.json({ error: "Could not revoke active sessions. MFA remains enabled." }, { status: 500 });
  }

  await clearMfaRecord(kind, session.accountId);
  await db.uciAuditLog
    .create({
      data: {
        actor: session.email,
        action: "auth.mfa_disabled",
        entity: "Mfa",
        entityId: session.accountId,
        detail: JSON.stringify({ kind, ip }),
      },
    })
    .catch(() => {});
  return NextResponse.json({ ok: true, mfaEnabled: false });
}
