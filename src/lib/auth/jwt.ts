/**
 * JWT codec — jose (HS256), the single token format for the platform.
 */
import { SignJWT, jwtVerify } from "jose";
import { resolveAuthSecret } from "@/lib/auth/secret";
import { ALL_ROLES, normalizeRole, type UserRole } from "@/lib/rbac";

export const AUTH_COOKIE = "auth_token";
export const TOKEN_TTL_SECONDS = 60 * 60 * 24;

export type AuthToken = {
  userId: string;
  role: UserRole;
  sessionId: string;
  email: string;
  name: string;
  expiresAt: number;
  issuedAt?: number;
  sessionVersion?: number;
};

const encoder = new TextEncoder();

function secretKey(): Uint8Array {
  return encoder.encode(resolveAuthSecret());
}

export async function createToken(
  userId: string,
  role: string,
  extra: { email?: string; name?: string; sessionId?: string; sessionVersion?: number } = {},
): Promise<string> {
  const normalized = normalizeRole(role);
  if (!normalized) throw new Error(`createToken: invalid role "${role}"`);

  return new SignJWT({
    role: normalized,
    email: extra.email ?? "",
    name: extra.name ?? "",
    ...(typeof extra.sessionVersion === "number" ? { sv: extra.sessionVersion } : {}),
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(userId)
    .setJti(extra.sessionId ?? crypto.randomUUID())
    .setIssuedAt()
    .setIssuer("alaminn.info")
    .setAudience("alaminn-admin")
    .setExpirationTime("24h")
    .sign(secretKey());
}

export async function verifyToken(token: string | undefined | null): Promise<AuthToken | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: ["HS256"],
      issuer: "alaminn.info",
      audience: "alaminn-admin",
    });

    const userId = payload.sub;
    const role = normalizeRole(typeof payload.role === "string" ? payload.role : "");
    if (!userId || !role || !ALL_ROLES.includes(role)) return null;
    if (typeof payload.exp !== "number" || typeof payload.jti !== "string" || !payload.jti) return null;
    if (
      payload.sv !== undefined &&
      (typeof payload.sv !== "number" || !Number.isInteger(payload.sv) || payload.sv < 0)
    ) {
      return null;
    }

    return {
      userId,
      role,
      sessionId: payload.jti,
      email: typeof payload.email === "string" ? payload.email : "",
      name: typeof payload.name === "string" ? payload.name : "",
      expiresAt: payload.exp,
      ...(typeof payload.iat === "number" ? { issuedAt: payload.iat } : {}),
      ...(typeof payload.sv === "number" ? { sessionVersion: payload.sv } : {}),
    };
  } catch {
    return null;
  }
}

export function authCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: TOKEN_TTL_SECONDS,
  };
}
