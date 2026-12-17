import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { destroySession, getSessionUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** POST /api/auth/logout — revokes both staff and bridged admin sessions and clears all auth cookies. */
export async function POST() {
  const user = await getSessionUser();
  try {
    await destroySession();
  } catch (err) {
    console.error("[auth/logout] revocation error", err);
    return NextResponse.json(
      { ok: false, error: "Could not revoke session." },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
  if (user) {
    await db.uciAuditLog.create({
      data: { actor: user.email, action: "auth.logout", entity: "StaffAccount", entityId: user.accountId },
    }).catch(() => {});
  }
  return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
