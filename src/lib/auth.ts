/**
 * Authentication — custom JWT (jose), httpOnly cookie, one system.
 * -------------------------------------------------------------------
 * Rule 1 (non-negotiable):
 *   - Tokens are signed JWTs (jose, HS256, 24h) stored in the httpOnly
 *     `auth_token` cookie. The browser never sees or stores the token,
 *     and the frontend never sends `Authorization: Bearer`.
 *   - No NextAuth. No localStorage. No second token format.
 *   - `requireAuth()` / `requirePermission()` are the only server-side
 *     entry points; both re-check the user against the database so a
 *     suspended account or changed role takes effect immediately.
 *
 * Token creation/verification itself lives in `@/lib/auth/jwt` so the same
 * code runs in `src/proxy.ts` and in Node route handlers.
 *
 * Password hashing: one asynchronous policy for users and staff, implemented
 * in `@/lib/auth/password` (node:crypto scrypt on the lib pool). Legacy bcrypt
 * and scrypt hashes are still accepted by `verifyPassword()` and are upgraded
 * transparently on the next successful login.
 */
import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { normalizeRole, type UserRole, type Permission } from "@/lib/rbac";
import { AUTH_COOKIE, TOKEN_TTL_SECONDS, createToken, verifyToken, authCookieOptions } from "@/lib/auth/jwt";

/** Legacy cookie used by pre-JWT builds. Cleared on login/logout. */
const LEGACY_COOKIE = "alaminn_session";

// Re-export the JWT primitives required by Rule 1b.
export { AUTH_COOKIE, TOKEN_TTL_SECONDS, createToken, verifyToken };

// One password policy for every identity domain. These are async: hashing and
// verification run off the event loop (see ./auth/password).
export {
  hashPassword,
  verifyPassword,
  verifyPasswordWithDummy,
  needsPasswordRehash,
  timingDummyHash,
  passwordHashParams,
  PasswordBusyError,
} from "@/lib/auth/password";

export type Session = {
  userId: string;
  role: UserRole;
  email: string;
  name: string;
  expiresAt: number; // epoch sec
};

export type Auth = {
  authSecret: string;
};

/**
 * Build, sign, and set the JWT session cookie. Called after successful login.
 * Also clears the legacy pre-JWT cookie so there is only ever one session.
 */
export async function setSessionCookie(token: string) {
  const store = await cookies();
  store.set(AUTH_COOKIE, token, authCookieOptions());
  try {
    store.delete(LEGACY_COOKIE);
  } catch {
    // no-op
  }
}

/** Clear the session cookie(s) with matching security attributes. */
export async function clearSessionCookie() {
  const store = await cookies();
  const clearOpts = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: new Date(0),
    maxAge: 0,
  };
  store.set(AUTH_COOKIE, "", clearOpts);
  try {
    store.set(LEGACY_COOKIE, "", clearOpts);
  } catch {
    // no-op
  }
}

/**
 * Read & validate the session from the cookie store.
 * Returns null if: no cookie, invalid signature, expired token, or the
 * user no longer exists / is not active.
 */
async function sessionFromToken(token: string | undefined): Promise<Session | null> {
  const payload = await verifyToken(token);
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
    // Reject JWTs issued for a superseded sessionVersion or prior to passwordChangedAt.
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
    const role = normalizeRole(record.user.role);
    if (!role) return null;
    return {
      userId: record.user.id,
      role,
      email: record.user.email,
      name: record.user.name,
      expiresAt: payload.expiresAt,
    };
  } catch {
    // An unavailable session store must never authorize a request.
    return null;
  }
}

export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  return sessionFromToken(store.get(AUTH_COOKIE)?.value);
}

/** Validate both the JWT and the current, revocable database session. */
export async function getSessionFromRequest(req: NextRequest): Promise<Session | null> {
  return sessionFromToken(req.cookies.get(AUTH_COOKIE)?.value);
}

function unauthorized(message = "Authentication required.") {
  return NextResponse.json(
    {
      success: false,
      error: "unauthorized",
      message,
      data: null,
      meta: {},
      errors: ["unauthenticated"],
    },
    { status: 401 }
  );
}

/**
 * Route-handler auth guard (Rule 3a).
 *
 *   const auth = await requireAuth(req);
 *   if (!auth.user) return auth.error;
 *
 * Verifies the JWT *and* that the account still exists and is active.
 */
export async function requireAuth(
  req: NextRequest
): Promise<{ user: Session; error: null } | { user: null; error: NextResponse }> {
  const session = await getSessionFromRequest(req);
  if (!session) return { user: null, error: unauthorized() };

  try {
    const user = await db.user.findUnique({
      where: { id: session.userId },
      select: { id: true, email: true, name: true, role: true, status: true },
    });
    if (!user || user.status !== "active") {
      return { user: null, error: unauthorized("Account is not active.") };
    }
    const role = normalizeRole(user.role);
    if (!role) {
      return {
        user: null,
        error: NextResponse.json(
          { success: false, error: "forbidden", message: "Invalid role.", data: null, meta: {}, errors: ["role_invalid"] },
          { status: 403 }
        ),
      };
    }
    return {
      user: { userId: user.id, role, email: user.email, name: user.name, expiresAt: session.expiresAt },
      error: null,
    };
  } catch {
    return {
      user: null,
      error: NextResponse.json(
        { success: false, error: "server_error", message: "Authentication check failed.", data: null, meta: {}, errors: ["auth_check_failed"] },
        { status: 500 }
      ),
    };
  }
}

/**
 * Route-handler permission guard. Returns the session if the user has `perm`,
 * otherwise a 401/403 NextResponse.
 *
 *   const guard = await requirePermission(req, "contacts.view");
 *   if (guard.denied) return guard.response;
 */
export async function requirePermission(
  req: NextRequest,
  perm: Permission
): Promise<{ denied: true; response: Response } | { denied: false; session: Session }> {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return { denied: true, response: unauthorized() };
  }

  try {
    const user = await db.user.findUnique({
      where: { id: session.userId },
      select: { id: true, email: true, name: true, role: true, status: true },
    });
    if (!user || user.status !== "active") {
      return { denied: true, response: unauthorized("Account is not active.") };
    }
    const currentRole = normalizeRole(user.role);
    if (!currentRole) {
      return {
        denied: true,
        response: NextResponse.json(
          { success: false, error: "forbidden", message: "Invalid role.", data: null, meta: {}, errors: ["role_invalid"] },
          { status: 403 }
        ),
      };
    }
    const { hasPermission } = await import("@/lib/rbac");
    if (!hasPermission(currentRole, perm)) {
      return {
        denied: true,
        response: NextResponse.json(
          { success: false, error: "forbidden", message: "Insufficient permissions.", data: null, meta: {}, errors: ["forbidden"] },
          { status: 403 }
        ),
      };
    }
    return {
      denied: false,
      session: { ...session, role: currentRole, email: user.email, name: user.name },
    };
  } catch {
    return {
      denied: true,
      response: NextResponse.json(
        { success: false, error: "server_error", message: "Authentication check failed.", data: null, meta: {}, errors: ["auth_check_failed"] },
        { status: 500 }
      ),
    };
  }
}

/** Generate a random token (for newsletter verification, password reset, etc.). */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("hex");
}
