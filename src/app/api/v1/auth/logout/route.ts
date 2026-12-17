import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie as clearAdminCookie } from "@/lib/auth";
import { AUTH_COOKIE, verifyToken } from "@/lib/auth/jwt";
import { clearSessionCookie as clearStaffCookie } from "@/lib/auth/session";
import { SESSION_COOKIE } from "@/lib/auth/token";
import { staffTokenHash } from "@/lib/auth/staff-token-session";
import { clearMfaChallengeCookie } from "@/lib/auth/mfa-challenge";
import { db } from "@/lib/db";
import { createHash } from "crypto";
import { clientIp } from "@/lib/auth/ratelimit";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;

function clearStaffCookieOnResponse(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

function ok(message = "Signed out.") {
  const res = NextResponse.json(
    { success: true, message, data: null, meta: {}, errors: [] },
    { headers: NO_STORE },
  );
  clearStaffCookieOnResponse(res);
  clearMfaChallengeCookie(res);
  return res;
}

function ipHash(req: NextRequest) {
  return createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 16);
}

/**
 * POST /api/v1/auth/logout
 * Revokes both the active `AdminSession` (`auth_token`) and any active
 * `StaffSession` (`alo_session`), and clears all session/challenge cookies
 * with matching security attributes.
 */
export async function POST(req: NextRequest) {
  try {
    const adminSession = await verifyToken(req.cookies.get(AUTH_COOKIE)?.value);
    if (adminSession) {
      await db.adminSession.deleteMany({
        where: { id: adminSession.sessionId, userId: adminSession.userId },
      });
      try {
        await db.auditLog.create({
          data: {
            actorId: adminSession.userId,
            action: "auth.logout",
            resource: "user",
            resourceId: adminSession.userId,
            meta: JSON.stringify({ role: adminSession.role }),
            ipHash: ipHash(req),
          },
        });
      } catch {
        // no-op — audit log failure must not block logout
      }
    }

    const staffToken = req.cookies.get(SESSION_COOKIE)?.value;
    if (staffToken && db.staffSession?.deleteMany) {
      await db.staffSession.deleteMany({ where: { tokenHash: staffTokenHash(staffToken) } });
    }

    await clearAdminCookie();
    await clearStaffCookie().catch(() => {});
    return ok();
  } catch (e) {
    console.error("[auth/logout] error", e);
    // Clearing local cookies is useful, but do not claim revocation when
    // the session store could not be reached.
    await clearAdminCookie();
    await clearStaffCookie().catch(() => {});
    const res = NextResponse.json(
      { success: false, message: "Could not revoke session.", errors: ["revocation_failed"] },
      { status: 503, headers: NO_STORE },
    );
    clearStaffCookieOnResponse(res);
    clearMfaChallengeCookie(res);
    return res;
  }
}
