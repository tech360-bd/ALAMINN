import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { clientIp, rateLimit } from "@/lib/auth/ratelimit";
import { createToken, setSessionCookie as setAdminCookie, TOKEN_TTL_SECONDS } from "@/lib/auth";
import { createSession, setSessionCookie as setStaffCookie } from "@/lib/auth/session";
import { normalizeRole, ALL_ROLES } from "@/lib/rbac";
import {
  consumeRecoveryCode,
  decryptTotpSecret,
  getMfaRecord,
  saveMfaRecord,
  verifyMfaChallenge,
  verifyTotp,
} from "@/lib/auth/mfa";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  // 6-digit TOTP code, or a one-time recovery code (XXXX-XXXX).
  code: z.string().min(6).max(16),
  challenge: z.string().min(10).max(2000),
});

/**
 * POST /api/auth/mfa/verify — second-factor step after password login.
 * Verifies the signed challenge + TOTP code (with replay protection),
 * then issues the normal session for the account kind.
 */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const rl = rateLimit({ key: `mfa-verify:${ip}`, limit: 10, windowMs: 15 * 60_000 });
  if (!rl.ok) return NextResponse.json({ error: "Too many attempts. Try signing in again later." }, { status: 429 });

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "A 6-digit code and challenge are required" }, { status: 400 });

  const challenge = await verifyMfaChallenge(parsed.data.challenge);
  if (!challenge) return NextResponse.json({ error: "Challenge expired — sign in again" }, { status: 401 });

  const record = await getMfaRecord(challenge.kind, challenge.accountId);
  if (!record?.enabled) return NextResponse.json({ error: "MFA is not enabled for this account" }, { status: 400 });

  const recoveryRemaining = consumeRecoveryCode(record, parsed.data.code);
  if (recoveryRemaining !== null) {
    await saveMfaRecord(challenge.kind, challenge.accountId, { ...record, recoveryHashes: recoveryRemaining });
    await db.uciAuditLog
      .create({
        data: {
          actor: `mfa:${challenge.kind}:${challenge.accountId}`,
          action: "auth.mfa_recovery_used",
          entity: "Mfa",
          entityId: challenge.accountId,
          detail: JSON.stringify({ kind: challenge.kind, ip, remaining: recoveryRemaining.length }),
        },
      })
      .catch(() => {});
  } else {
    const counter = verifyTotp(decryptTotpSecret(record.enc), parsed.data.code);
    if (counter === null || counter <= record.lastCounter) {
      return NextResponse.json({ error: "Invalid or already-used code" }, { status: 401 });
    }
    await saveMfaRecord(challenge.kind, challenge.accountId, { ...record, lastCounter: counter });
  }

  if (challenge.kind === "staff") {
    const account = await db.staffAccount.findUnique({ where: { id: challenge.accountId } });
    if (!account || !account.isActive) return NextResponse.json({ error: "Account unavailable" }, { status: 401 });
    const issued = await db.$transaction(async (tx) => {
      const changed = await tx.staffAccount.updateMany({
        where: { id: account.id, isActive: true },
        data: { lastLoginAt: new Date() },
      });
      if (changed.count !== 1) return null;
      const session = await createSession(account.id, account.role, { ip, userAgent: req.headers.get("user-agent") ?? undefined }, tx);
      await tx.uciAuditLog.create({
        data: { actor: account.email, action: "auth.mfa_login", entity: "StaffAccount", entityId: account.id, detail: JSON.stringify({ ip }) },
      });
      return session;
    });
    if (!issued) return NextResponse.json({ error: "Account unavailable" }, { status: 401 });
    await setStaffCookie(issued.token, issued.expiresAt);
    return NextResponse.json({
      ok: true,
      success: true,
      kind: "staff",
      account: { email: account.email, name: account.name, role: account.role },
      user: { id: account.id, email: account.email, name: account.name, role: account.role },
    });
  }

  const user = await db.user.findUnique({ where: { id: challenge.accountId } });
  if (!user || user.status !== "active") return NextResponse.json({ error: "Account unavailable" }, { status: 401 });
  const role = normalizeRole(user.role);
  if (!role || !ALL_ROLES.includes(role)) return NextResponse.json({ error: "Account has an invalid role" }, { status: 403 });

  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);
  const issued = await db.$transaction(async (tx) => {
    const changed = await tx.user.updateMany({
      where: { id: user.id, status: "active" },
      data: { lastLoginAt: new Date() },
    });
    if (changed.count !== 1) return false;
    await tx.adminSession.create({ data: { id: sessionId, userId: user.id, expiresAt } });
    return true;
  });
  if (!issued) return NextResponse.json({ error: "Account unavailable" }, { status: 401 });
  const token = await createToken(user.id, role, {
    email: user.email,
    name: user.name,
    sessionId,
    sessionVersion: user.sessionVersion,
  });
  await setAdminCookie(token);
  await db.auditLog
    .create({
      data: {
        actorId: user.id,
        action: "auth.mfa_login_success",
        resource: "user",
        resourceId: user.id,
        meta: JSON.stringify({ role }),
        ipHash: createHash("sha256").update(ip).digest("hex").slice(0, 16),
      },
    })
    .catch(() => {});

  return NextResponse.json({
    ok: true,
    success: true,
    kind: "admin",
    user: { id: user.id, email: user.email, name: user.name, role },
    account: { email: user.email, name: user.name, role },
  });
}
