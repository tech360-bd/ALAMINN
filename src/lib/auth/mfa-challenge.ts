import { SignJWT, jwtVerify } from "jose";
import { createHash, randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { resolveAuthSecret } from "@/lib/auth/secret";
import { passwordStamp } from "@/lib/auth/mfa";

export const MFA_CHALLENGE_COOKIE = "admin_mfa_challenge";
export const MFA_CHALLENGE_TTL_SECONDS = 5 * 60; // 5 minutes

export type MfaChallengeSource = "user" | "legacy_setting";

export type ChallengePayload = {
  userId: string;
  email: string;
  role: string;
  challengeId: string;
  purpose: "mfa_login";
  source: MfaChallengeSource;
  pwdStamp?: string;
  sessionVersion?: number;
};

function secretKey() {
  // Derive a separate key for MFA challenges to avoid cross-protocol confusion.
  const base = resolveAuthSecret();
  return new TextEncoder().encode(createHash("sha256").update(`mfa-challenge:${base}`).digest("hex"));
}

export async function createMfaChallengeToken(payload: {
  userId: string;
  email: string;
  role: string;
  passwordHash?: string;
  sessionVersion?: number;
  source?: MfaChallengeSource;
}): Promise<{ token: string; challengeId: string; expiresAt: Date }> {
  const challengeId = randomUUID();
  const expiresAt = new Date(Date.now() + MFA_CHALLENGE_TTL_SECONDS * 1000);
  const claims: Record<string, unknown> = {
    email: payload.email,
    role: payload.role,
    purpose: "mfa_login",
    source: payload.source ?? "user",
  };
  if (payload.passwordHash) claims.pwdStamp = passwordStamp(payload.passwordHash);
  if (typeof payload.sessionVersion === "number") claims.sv = payload.sessionVersion;

  const token = await new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(payload.userId)
    .setJti(challengeId)
    .setIssuedAt()
    .setIssuer("alaminn.info")
    .setAudience("alaminn-admin-mfa")
    .setExpirationTime(`${MFA_CHALLENGE_TTL_SECONDS}s`)
    .sign(secretKey());
  return { token, challengeId, expiresAt };
}

export async function verifyMfaChallengeToken(token: string | undefined | null): Promise<ChallengePayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: ["HS256"],
      issuer: "alaminn.info",
      audience: "alaminn-admin-mfa",
    });
    if (payload.purpose !== "mfa_login") return null;
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    if (typeof payload.jti !== "string" || !payload.jti) return null;
    if (typeof payload.email !== "string") return null;
    if (typeof payload.role !== "string") return null;
    const source: MfaChallengeSource =
      payload.source === "legacy_setting" ? "legacy_setting" : "user";
    return {
      userId: payload.sub,
      email: payload.email,
      role: payload.role,
      challengeId: payload.jti,
      purpose: "mfa_login",
      source,
      ...(typeof payload.pwdStamp === "string" ? { pwdStamp: payload.pwdStamp } : {}),
      ...(typeof payload.sv === "number" ? { sessionVersion: payload.sv } : {}),
    };
  } catch {
    return null;
  }
}

export function mfaChallengeCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
    maxAge: MFA_CHALLENGE_TTL_SECONDS,
  };
}

export function setMfaChallengeCookie(res: NextResponse, token: string, expiresAt: Date) {
  res.cookies.set(MFA_CHALLENGE_COOKIE, token, mfaChallengeCookieOptions(expiresAt));
}

export function clearMfaChallengeCookie(res: NextResponse) {
  res.cookies.set(MFA_CHALLENGE_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
    maxAge: 0,
  });
}

export function readMfaChallengeCookie(req: NextRequest): string | undefined {
  return req.cookies.get(MFA_CHALLENGE_COOKIE)?.value;
}
