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
  consumeMfaChallengeOnce,
  consumeRecoveryCode,
  decryptTotpSecret,
  isMfaChallengeUsed,
  needsMfaReencryption,
  passwordStamp,
  reencryptTotpSecret,
  updateMfaRecordAtomic,
  verifyMfaChallenge,
  verifyTotp,
} from "@/lib/auth/mfa";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  // 6-digit TOTP code, or a one-time recovery code (XXXX-XXXX).
  code: z.string().min(6).max(16),
  challenge: z.string().min(10).max(2000),
});

type FactorOutcome =
  | { ok: false; status: number; error: string }
  | { ok: true; method: "recovery" | "totp"; remaining: number };

/**
 * POST /api/auth/mfa/verify — second-factor step after password login.
 *
 * Security invariants:
 * - IP-level AND account-level rate limits.
 * - Challenge must be validly signed, single-use (`jti` committed via unique key),
 *   and match the account's current password hash / sessionVersion BEFORE any factor
 *   counter or recovery code is consumed.
 * - TOTP counter advancement and recovery code consumption happen via atomic CAS.
 * - Corrupted MFA records or undecryptable secrets fail closed (503).
 */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const ipRl = rateLimit({ key: `mfa-verify:ip:${ip}`, limit: 20, windowMs: 15 * 60_000 });
  if (!ipRl.ok) {
    return NextResponse.json({ error: "Too many attempts. Try signing in again later." }, { status: 429 });
  }

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "A 6-digit code and challenge are required" }, { status: 400 });
  }

  const challenge = await verifyMfaChallenge(parsed.data.challenge);
  if (!challenge) return NextResponse.json({ error: "Challenge expired — sign in again" }, { status: 401 });

  const acctRl = rateLimit({
    key: `mfa-verify:acct:${challenge.kind}:${challenge.accountId}`,
    limit: 10,
    windowMs: 15 * 60_000,
  });
  if (!acctRl.ok) {
    return NextResponse.json({ error: "Too many attempts for this account. Try signing in again later." }, { status: 429 });
  }

  // Reject already-redeemed challenges before touching TOTP/recovery state.
  if (await isMfaChallengeUsed(challenge.jti)) {
    return NextResponse.json({ error: "Challenge already used — sign in again" }, { status: 401 });
  }

  // Validate account status and credential binding BEFORE consuming TOTP/recovery state.
  if (challenge.kind === "staff") {
    const account = await db.staffAccount.findUnique({ where: { id: challenge.accountId } });
    if (!account || !account.isActive) {
      return NextResponse.json({ error: "Account unavailable" }, { status: 401 });
    }
    if (challenge.pwdStamp && challenge.pwdStamp !== passwordStamp(account.passwordHash)) {
      return NextResponse.json({ error: "Challenge expired — sign in again" }, { status: 401 });
    }

    const factorResult = await updateMfaRecordAtomic<FactorOutcome>("staff", account.id, (record) => {
      if (!record.enabled) return { commit: false, result: { ok: false as const, status: 400, error: "MFA is not enabled for this account" } };
      const recoveryRemaining = consumeRecoveryCode(record, parsed.data.code);
      if (recoveryRemaining !== null) {
        return {
          commit: true,
          next: { ...record, recoveryHashes: recoveryRemaining },
          result: { ok: true as const, method: "recovery" as const, remaining: recoveryRemaining.length },
        };
      }
      let secretPlain: string;
      try {
        secretPlain = decryptTotpSecret(record.enc);
      } catch {
        return { commit: false, result: { ok: false as const, status: 503, error: "MFA secret unavailable. Contact an administrator." } };
      }
      const counter = verifyTotp(secretPlain, parsed.data.code);
      if (counter === null || counter <= record.lastCounter) {
        return { commit: false, result: { ok: false as const, status: 401, error: "Invalid or already-used code" } };
      }
      const enc = needsMfaReencryption(record.enc) ? reencryptTotpSecret(record.enc) : record.enc;
      return {
        commit: true,
        next: { ...record, enc, lastCounter: counter },
        result: { ok: true as const, method: "totp" as const, remaining: -1 },
      };
    });

    if (factorResult.status === "none") {
      return NextResponse.json({ error: "MFA is not enabled for this account" }, { status: 400 });
    }
    if (factorResult.status === "corrupt") {
      return NextResponse.json({ error: "MFA configuration unavailable. Contact an administrator." }, { status: 503 });
    }
    if (factorResult.status === "conflict") {
      return NextResponse.json({ error: "Concurrent verification detected. Please retry." }, { status: 409 });
    }
    if (!factorResult.result.ok) {
      return NextResponse.json({ error: factorResult.result.error }, { status: factorResult.result.status });
    }
    const factor = factorResult.result;

    const issued = await db.$transaction(async (tx) => {
      const challengeUnused = await consumeMfaChallengeOnce(challenge.jti, tx);
      if (!challengeUnused) return { ok: false as const, error: "Challenge already used — sign in again" };
      const changed = await tx.staffAccount.updateMany({
        where: { id: account.id, isActive: true, passwordHash: account.passwordHash },
        data: { lastLoginAt: new Date() },
      });
      if (changed.count !== 1) return { ok: false as const, error: "Account unavailable" };
      const session = await createSession(account.id, account.role, { ip, userAgent: req.headers.get("user-agent") ?? undefined }, tx);
      if (factor.method === "recovery") {
        await tx.uciAuditLog.create({
          data: {
            actor: account.email,
            action: "auth.mfa_recovery_used",
            entity: "Mfa",
            entityId: account.id,
            detail: JSON.stringify({ kind: "staff", ip, remaining: factor.remaining }),
          },
        });
      }
      await tx.uciAuditLog.create({
        data: { actor: account.email, action: "auth.mfa_login", entity: "StaffAccount", entityId: account.id, detail: JSON.stringify({ ip }) },
      });
      return { ok: true as const, session };
    });

    if (!issued.ok) return NextResponse.json({ error: issued.error }, { status: 401 });
    await setStaffCookie(issued.session.token, issued.session.expiresAt);
    return NextResponse.json({
      ok: true,
      success: true,
      kind: "staff",
      account: { email: account.email, name: account.name, role: account.role },
      user: { id: account.id, email: account.email, name: account.name, role: account.role },
    });
  }

  // Admin account path
  const user = await db.user.findUnique({ where: { id: challenge.accountId } });
  if (!user || user.status !== "active") {
    return NextResponse.json({ error: "Account unavailable" }, { status: 401 });
  }
  const role = normalizeRole(user.role);
  if (!role || !ALL_ROLES.includes(role)) {
    return NextResponse.json({ error: "Account has an invalid role" }, { status: 403 });
  }
  if (challenge.pwdStamp && (!user.passwordHash || challenge.pwdStamp !== passwordStamp(user.passwordHash))) {
    return NextResponse.json({ error: "Challenge expired — sign in again" }, { status: 401 });
  }
  if (challenge.sessionVersion !== undefined && challenge.sessionVersion !== user.sessionVersion) {
    return NextResponse.json({ error: "Challenge expired — sign in again" }, { status: 401 });
  }

  const factorResult = await updateMfaRecordAtomic<FactorOutcome>("admin", user.id, (record) => {
    if (!record.enabled) return { commit: false, result: { ok: false as const, status: 400, error: "MFA is not enabled for this account" } };
    const recoveryRemaining = consumeRecoveryCode(record, parsed.data.code);
    if (recoveryRemaining !== null) {
      return {
        commit: true,
        next: { ...record, recoveryHashes: recoveryRemaining },
        result: { ok: true as const, method: "recovery" as const, remaining: recoveryRemaining.length },
      };
    }
    let secretPlain: string;
    try {
      secretPlain = decryptTotpSecret(record.enc);
    } catch {
      return { commit: false, result: { ok: false as const, status: 503, error: "MFA secret unavailable. Contact an administrator." } };
    }
    const counter = verifyTotp(secretPlain, parsed.data.code);
    if (counter === null || counter <= record.lastCounter) {
      return { commit: false, result: { ok: false as const, status: 401, error: "Invalid or already-used code" } };
    }
    const enc = needsMfaReencryption(record.enc) ? reencryptTotpSecret(record.enc) : record.enc;
    return {
      commit: true,
      next: { ...record, enc, lastCounter: counter },
      result: { ok: true as const, method: "totp" as const, remaining: -1 },
    };
  });

  if (factorResult.status === "none") {
    return NextResponse.json({ error: "MFA is not enabled for this account" }, { status: 400 });
  }
  if (factorResult.status === "corrupt") {
    return NextResponse.json({ error: "MFA configuration unavailable. Contact an administrator." }, { status: 503 });
  }
  if (factorResult.status === "conflict") {
    return NextResponse.json({ error: "Concurrent verification detected. Please retry." }, { status: 409 });
  }
  if (!factorResult.result.ok) {
    return NextResponse.json({ error: factorResult.result.error }, { status: factorResult.result.status });
  }

  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);
  const issued = await db.$transaction(async (tx) => {
    const challengeUnused = await consumeMfaChallengeOnce(challenge.jti, tx);
    if (!challengeUnused) return { ok: false as const, error: "Challenge already used — sign in again" };
    const changed = await tx.user.updateMany({
      where: {
        id: user.id,
        status: "active",
        passwordHash: user.passwordHash,
        sessionVersion: user.sessionVersion,
      },
      data: { lastLoginAt: new Date() },
    });
    if (changed.count !== 1) return { ok: false as const, error: "Account unavailable" };
    await tx.adminSession.create({ data: { id: sessionId, userId: user.id, expiresAt } });
    return { ok: true as const };
  });
  if (!issued.ok) return NextResponse.json({ error: issued.error }, { status: 401 });

  const token = await createToken(user.id, role, {
    email: user.email,
    name: user.name,
    sessionId,
    sessionVersion: user.sessionVersion,
  });
  await setAdminCookie(token);
  if (factorResult.result.method === "recovery") {
    await db.uciAuditLog
      .create({
        data: {
          actor: user.email,
          action: "auth.mfa_recovery_used",
          entity: "Mfa",
          entityId: user.id,
          detail: JSON.stringify({ kind: "admin", ip, remaining: factorResult.result.remaining }),
        },
      })
      .catch(() => {});
  }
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
