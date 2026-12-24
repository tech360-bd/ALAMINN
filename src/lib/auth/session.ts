/**
 * Server-side session management (node runtime).
 * - Cookie: httpOnly, SameSite=Lax, Secure in production.
 * - Every token maps to a revocable StaffSession row (tokenHash = staffTokenHash(token)).
 * - getSessionUser() is the source of truth for STAFF-domain API routes
 *   (`/api/staff`, `/api/uci`, `/api/settings`, `/api/umc`, `/api/auth/mfa/*`):
 *   it verifies the HMAC (or the bridged Command Center JWT), then confirms
 *   the session still exists and the account is active.
 *
 * Authentication domains are deliberately separate — do not confuse them:
 *   - Staff domain (`alo_session`, HMAC + `StaffSession`): `/login`,
 *     `/admin/uci`, `/api/uci/**`, `/api/staff/**`, `/api/umc/**`,
 *     `/api/settings`, and `/api/auth/mfa/*`. Enforced by `staffGate` in
 *     `src/proxy.ts`, which bridges a valid `auth_token` JWT into a staff role.
 *   - Command Center admin domain (`auth_token`, JWT + `AdminSession` +
 *     `sessionVersion`/`passwordChangedAt`): `/admin/**` and
 *     `/api/v1/admin/**`. Enforced by `adminGate` in `src/proxy.ts` and
 *     `requireAuth`/`requirePermission` in `src/lib/auth.ts`; it intentionally
 *     rejects `alo_session`-only requests.
 */
import { createHmac, randomInt, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { AUTH_COOKIE, verifyToken } from "./jwt";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signToken } from "./token";
import { resolveStaffSecret } from "./secret";
import { authenticateStaffToken, staffTokenHash } from "./staff-token-session";
import { mapUserRoleToStaffRole, type StaffRole } from "./rbac";
import { MFA_CHALLENGE_COOKIE } from "./mfa-challenge";

export interface SessionUser {
  sessionId: string;
  accountId: string;
  email: string;
  name: string;
  role: StaffRole;
}

export function sessionSecret(): string {
  const secret = resolveStaffSecret();
  if (!secret) {
    throw new Error("SESSION_SECRET is missing or too short — refusing to issue sessions.");
  }
  return secret;
}

export async function createSession(
  accountId: string,
  role: string,
  meta: { ip?: string; userAgent?: string },
  tx: Pick<Prisma.TransactionClient, "staffSession">,
): Promise<{ token: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  const id = randomUUID();
  const token = await signToken(
    { sid: id, uid: accountId, role, exp: Math.floor(expiresAt.getTime() / 1000) }, sessionSecret(),
  );
  await tx.staffSession.create({ data: {
    id, accountId, tokenHash: staffTokenHash(token), expiresAt,
    ip: meta.ip ?? null, userAgent: meta.userAgent?.slice(0, 300) ?? null,
  } });
  return { token, expiresAt };
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(0),
    maxAge: 0,
  });
}

/**
 * Full verification: checks legacy `StaffSession` cookie first for backward
 * compatibility, then falls back to the canonical `auth_token` Command Center
 * JWT + `AdminSession` record so there is a single unified authentication
 * source of truth across admin, UCI, and UMC routes.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const staffCookie = jar.get(SESSION_COOKIE)?.value;
  if (staffCookie) {
    const staffUser = await authenticateStaffToken(db, staffCookie);
    if (staffUser) return staffUser;
  }

  const adminToken = jar.get(AUTH_COOKIE)?.value;
  if (!adminToken) return null;
  const payload = await verifyToken(adminToken);
  if (!payload) return null;

  try {
    const record = await db.adminSession.findUnique({
      where: { id: payload.sessionId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            role: true,
            status: true,
            sessionVersion: true,
            passwordChangedAt: true,
          },
        },
      },
    });
    if (
      !record ||
      record.userId !== payload.userId ||
      record.expiresAt.getTime() <= Date.now() ||
      record.user.status !== "active"
    ) {
      return null;
    }
    if (
      typeof payload.sessionVersion === "number" &&
      typeof record.user.sessionVersion === "number" &&
      payload.sessionVersion !== record.user.sessionVersion
    ) {
      return null;
    }
    if (
      record.user.passwordChangedAt instanceof Date &&
      typeof payload.issuedAt === "number" &&
      payload.issuedAt * 1000 < record.user.passwordChangedAt.getTime() - 1000
    ) {
      return null;
    }
    const mappedRole = mapUserRoleToStaffRole(record.user.role);
    if (!mappedRole) return null;

    return {
      sessionId: record.id,
      accountId: record.user.id,
      email: record.user.email,
      name: record.user.name,
      role: mappedRole,
    };
  } catch {
    return null;
  }
}

/**
 * Revoke both authentication domains when present (staff `alo_session` AND
 * bridged Command Center `auth_token`) and clear all session/challenge cookies
 * with matching attributes. If database revocation fails, cookies are still
 * cleared and the error propagates so the caller does not falsely claim logout.
 */
export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const staffToken = jar.get(SESSION_COOKIE)?.value;
  const adminToken = jar.get(AUTH_COOKIE)?.value;
  const clearOpts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(0),
    maxAge: 0,
  };
  try {
    if (staffToken) {
      await db.staffSession.deleteMany({ where: { tokenHash: staffTokenHash(staffToken) } });
    }
    if (adminToken) {
      const payload = await verifyToken(adminToken);
      if (payload) {
        await db.adminSession.deleteMany({
          where: { id: payload.sessionId, userId: payload.userId },
        });
      }
    }
  } finally {
    await clearSessionCookie();
    jar.set(AUTH_COOKIE, "", clearOpts);
    jar.set("alaminn_session", "", clearOpts);
    jar.set(MFA_CHALLENGE_COOKIE, "", clearOpts);
  }
}

export function newResetCode(): string {
  return String(randomInt(1_000_000)).padStart(6, "0");
}

export function hashResetCode(accountId: string, code: string): string {
  return createHmac("sha256", sessionSecret()).update(`staff-reset:${accountId}:${code}`).digest("hex");
}
