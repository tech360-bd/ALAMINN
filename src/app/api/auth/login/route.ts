import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { verifyPasswordWithDummy, PasswordBusyError } from "@/lib/auth/password";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { clientIp } from "@/lib/auth/ratelimit";
import { consumeCriticalRateLimit } from "@/lib/security/rate-limit-distributed";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });

/** POST /api/auth/login — real credential check, revocable DB session, httpOnly cookie. */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
  }
  const email = parsed.data.email.trim().toLowerCase();

  const distributed = await consumeCriticalRateLimit({ key: `login:${ip}:${email}`, limit: 10, windowMs: 5 * 60_000 });
  if (!distributed.allowed) {
    return NextResponse.json(
      { error: distributed.degraded ? "Login is temporarily unavailable. Please try again shortly." : `Too many failed logins. Try again in ${distributed.retryAfterSec}s.` },
      { status: distributed.degraded ? 503 : 429, headers: { "retry-after": String(distributed.retryAfterSec) } },
    );
  }

  const account = await db.staffAccount.findUnique({ where: { email } });
  let ok: boolean;
  try {
    ok = await verifyPasswordWithDummy(parsed.data.password, account?.passwordHash);
  } catch (error) {
    if (error instanceof PasswordBusyError) {
      return NextResponse.json({ error: "Login is temporarily busy. Please try again in a few seconds." }, { status: 503 });
    }
    throw error;
  }
  if (!account || !ok) {
    // Constant-shape response: never reveal whether the account exists.
    await db.uciAuditLog.create({
      data: { actor: email, action: "auth.login_failed", entity: "StaffAccount", entityId: "-", detail: JSON.stringify({ ip }) },
    }).catch(() => {});
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }
  if (!account.isActive) {
    return NextResponse.json({ error: "This account is deactivated. Contact an administrator." }, { status: 403 });
  }

  // MFA second factor: correct password alone does not issue a session.
  const mfa = await getMfaRecord("staff", account.id);
  if (mfa?.enabled) {
    const mfaChallenge = await createMfaChallenge("staff", account.id);
    return NextResponse.json({ ok: false, mfaRequired: true, mfaChallenge });
  }
  // Enrollment transition: SUPER_ADMINs without MFA still sign in (no lockout),
  // but the response flags that enrollment is required at next opportunity.
  const mfaEnrollmentRequired = String(account.role) === "SUPER_ADMIN";

  // Lock and recheck the credential used for verification before issuing a
  // session. Reset and administrative password changes lock the same row.
  const issued = await db.$transaction(async (tx) => {
    const changed = await tx.staffAccount.updateMany({
      where: { id: account.id, passwordHash: account.passwordHash, isActive: true, role: account.role },
      data: { lastLoginAt: new Date() },
    });
    if (changed.count !== 1) return null;
    const session = await createSession(account.id, account.role, { ip, userAgent: req.headers.get("user-agent") ?? undefined }, tx);
    await tx.uciAuditLog.create({
      data: { actor: account.email, action: "auth.login", entity: "StaffAccount", entityId: account.id, detail: JSON.stringify({ ip }) },
    });
    return session;
  });
  if (!issued) return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  await setSessionCookie(issued.token, issued.expiresAt);

  return NextResponse.json({
    ok: true,
    account: { email: account.email, name: account.name, role: account.role },
    ...(mfaEnrollmentRequired ? { mfaEnrollmentRequired: true } : {}),
  });
}
