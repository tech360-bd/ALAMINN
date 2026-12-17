import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { clientIp, rateLimit, rateLimitKey } from "@/lib/auth/ratelimit";
import { consumeCriticalRateLimit, isDistributedRateLimitEnabled } from "@/lib/security/rate-limit-distributed";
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

class MfaVerifyAbortError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function evaluateFactor(
  record: Parameters<typeof consumeRecoveryCode>[0] & { enabled: boolean; enc: string; lastCounter: number },
  code: string,
): { commit: false; result: FactorOutcome } | { commit: true; next: typeof record; result: FactorOutcome } {
  if (!record.enabled) {
    return { commit: false, result: { ok: false, status: 400, error: "MFA is not enabled for this account" } };
  }
  const recoveryRemaining = consumeRecoveryCode(record, code);
  if (recoveryRemaining !== null) {
    return {
      commit: true,
      next: { ...record, recoveryHashes: recoveryRemaining },
      result: { ok: true, method: "recovery", remaining: recoveryRemaining.length },
    };
  }
  let secretPlain: string;
  try {
    secretPlain = decryptTotpSecret(record.enc);
  } catch {
    return { commit: false, result: { ok: false, status: 503, error: "MFA secret unavailable. Contact an administrator." } };
  }
  const counter = verifyTotp(secretPlain, code);
  if (counter === null || counter <= record.lastCounter) {
    return { commit: false, result: { ok: false, status: 401, error: "Invalid or already-used code" } };
  }
  const enc = needsMfaReencryption(record.enc) ? reencryptTotpSecret(record.enc) : record.enc;
  return {
    commit: true,
    next: { ...record, enc, lastCounter: counter },
    result: { ok: true, method: "totp", remaining: -1 },
  };
}

function assertFactorCommitted<T extends FactorOutcome>(
  factorResult: Awaited<ReturnType<typeof updateMfaRecordAtomic<T>>>,
): Extract<T, { ok: true }> {
  if (factorResult.status === "none") {
    throw new MfaVerifyAbortError(400, "MFA is not enabled for this account");
  }
  if (factorResult.status === "corrupt") {
    throw new MfaVerifyAbortError(503, "MFA configuration unavailable. Contact an administrator.");
  }
  if (factorResult.status === "conflict") {
    throw new MfaVerifyAbortError(409, "Concurrent verification detected. Please retry.");
  }
  if (!factorResult.result.ok) {
    throw new MfaVerifyAbortError(factorResult.result.status, factorResult.result.error);
  }
  return factorResult.result as Extract<T, { ok: true }>;
}

/**
 * POST /api/auth/mfa/verify — second-factor step after password login.
 *
 * Security invariants:
 * - IP-level AND account-level rate limits.
 * - Challenge consumption (`jti` unique key), factor counter / recovery code mutation,
 *   account binding verification, session issuance, and recovery audit occur inside a
 *   SINGLE database transaction so concurrent duplicate challenges cannot commit factor
 *   state for a losing request, and invalid codes roll back without burning the challenge.
 * - Corrupted MFA records or undecryptable secrets fail closed (503).
 */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const clientKey = rateLimitKey(req);
  const ipRl = rateLimit({ key: `mfa-verify:ip:${clientKey}`, limit: 20, windowMs: 15 * 60_000 });
  if (!ipRl.ok) {
    return NextResponse.json({ error: "Too many attempts. Try signing in again later." }, { status: 429 });
  }
  if (isDistributedRateLimitEnabled()) {
    const distIp = await consumeCriticalRateLimit({ key: `mfa-verify:ip:${clientKey}`, limit: 20, windowMs: 15 * 60_000 });
    if (!distIp.allowed) {
      return NextResponse.json(
        { error: distIp.degraded ? "MFA verification is temporarily unavailable." : "Too many attempts. Try signing in again later." },
        { status: distIp.degraded ? 503 : 429 },
      );
    }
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
  if (isDistributedRateLimitEnabled()) {
    const distAcct = await consumeCriticalRateLimit({
      key: `mfa-verify:acct:${challenge.kind}:${challenge.accountId}`,
      limit: 10,
      windowMs: 15 * 60_000,
    });
    if (!distAcct.allowed) {
      return NextResponse.json(
        { error: distAcct.degraded ? "MFA verification is temporarily unavailable." : "Too many attempts for this account. Try signing in again later." },
        { status: distAcct.degraded ? 503 : 429 },
      );
    }
  }

  // Fast-path rejection for already-redeemed challenges before opening a write transaction.
  if (await isMfaChallengeUsed(challenge.jti)) {
    return NextResponse.json({ error: "Challenge already used — sign in again" }, { status: 401 });
  }

  if (challenge.kind === "staff") {
    const account = await db.staffAccount.findUnique({ where: { id: challenge.accountId } });
    if (!account || !account.isActive) {
      return NextResponse.json({ error: "Account unavailable" }, { status: 401 });
    }
    if (challenge.pwdStamp && challenge.pwdStamp !== passwordStamp(account.passwordHash)) {
      return NextResponse.json({ error: "Challenge expired — sign in again" }, { status: 401 });
    }

    try {
      const session = await db.$transaction(async (tx) => {
        const challengeUnused = await consumeMfaChallengeOnce(challenge.jti, tx);
        if (!challengeUnused) {
          throw new MfaVerifyAbortError(401, "Challenge already used — sign in again");
        }
        const factorResult = await updateMfaRecordAtomic<FactorOutcome>(
          "staff",
          account.id,
          (record) => evaluateFactor(record, parsed.data.code),
          { tx },
        );
        const factor = assertFactorCommitted(factorResult);

        const changed = await tx.staffAccount.updateMany({
          where: { id: account.id, isActive: true, passwordHash: account.passwordHash },
          data: { lastLoginAt: new Date() },
        });
        if (changed.count !== 1) throw new MfaVerifyAbortError(401, "Account unavailable");

        const created = await createSession(
          account.id,
          account.role,
          { ip, userAgent: req.headers.get("user-agent") ?? undefined },
          tx,
        );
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
          data: {
            actor: account.email,
            action: "auth.mfa_login",
            entity: "StaffAccount",
            entityId: account.id,
            detail: JSON.stringify({ ip }),
          },
        });
        return created;
      });

      await setStaffCookie(session.token, session.expiresAt);
      return NextResponse.json({
        ok: true,
        success: true,
        kind: "staff",
        account: { email: account.email, name: account.name, role: account.role },
        user: { id: account.id, email: account.email, name: account.name, role: account.role },
      });
    } catch (err) {
      if (err instanceof MfaVerifyAbortError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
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

  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);
  try {
    const factor = await db.$transaction(async (tx) => {
      const challengeUnused = await consumeMfaChallengeOnce(challenge.jti, tx);
      if (!challengeUnused) {
        throw new MfaVerifyAbortError(401, "Challenge already used — sign in again");
      }
      const factorResult = await updateMfaRecordAtomic<FactorOutcome>(
        "admin",
        user.id,
        (record) => evaluateFactor(record, parsed.data.code),
        { tx },
      );
      const committed = assertFactorCommitted(factorResult);

      const changed = await tx.user.updateMany({
        where: {
          id: user.id,
          status: "active",
          passwordHash: user.passwordHash,
          sessionVersion: user.sessionVersion,
        },
        data: { lastLoginAt: new Date() },
      });
      if (changed.count !== 1) throw new MfaVerifyAbortError(401, "Account unavailable");

      await tx.adminSession.create({ data: { id: sessionId, userId: user.id, expiresAt } });
      if (committed.method === "recovery") {
        await tx.uciAuditLog.create({
          data: {
            actor: user.email,
            action: "auth.mfa_recovery_used",
            entity: "Mfa",
            entityId: user.id,
            detail: JSON.stringify({ kind: "admin", ip, remaining: committed.remaining }),
          },
        });
      }
      return committed;
    });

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
          meta: JSON.stringify({ role, method: factor.method }),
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
  } catch (err) {
    if (err instanceof MfaVerifyAbortError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
