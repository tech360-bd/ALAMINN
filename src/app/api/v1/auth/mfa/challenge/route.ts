import { withObservability } from "@/lib/observability";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { z } from "zod";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { createToken, setSessionCookie, TOKEN_TTL_SECONDS } from "@/lib/auth";
import { normalizeRole } from "@/lib/rbac";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import {
  clearMfaChallengeCookie,
  readMfaChallengeCookie,
  verifyMfaChallengeToken,
} from "@/lib/auth/mfa-challenge";
import {
  consumeMfaChallengeOnce,
  consumeRecoveryCode,
  decryptTotpSecret,
  isMfaChallengeUsed,
  needsMfaReencryption,
  parseRecoveryCodeHashes,
  passwordStamp,
  reencryptTotpSecret,
  serializeRecoveryCodeHashes,
  updateMfaRecordAtomic,
  verifyAndConsumeRecoveryCode,
  verifyTotpDetailed,
} from "@/lib/auth/mfa";
import { isMfaPrivilegedRole } from "@/lib/auth/mfa-policy";
import {
  auditIpHash,
  checkMfaAttemptGate,
  mfaFail,
  mfaOk,
  recordMfaFailure,
} from "@/lib/auth/mfa-route-helpers";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  code: z.string().trim().min(6).max(64),
});

const attempts = new BoundedRateLimitMap(5000);
const MAX_PAIR_ATTEMPTS = 5;
const MAX_ACCT_ATTEMPTS = 10;
const WINDOW_MS = 10 * 60_000;
const LOCK_MS = 15 * 60_000;

class ChallengeAbortError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly clearCookie = false,
  ) {
    super(message);
  }
}

export const POST = withObservability(async function POST(req: NextRequest) {
  const challengeToken = readMfaChallengeCookie(req);
  const challenge = await verifyMfaChallengeToken(challengeToken);
  if (!challenge) {
    const res = mfaFail("MFA challenge is missing or expired. Sign in again.", ["mfa_challenge_invalid"], 401);
    clearMfaChallengeCookie(res);
    return res;
  }

  // Account-scoped lockout (never keyed by per-login challengeId).
  const gate = await checkMfaAttemptGate({
    store: attempts,
    scope: "mfa-challenge",
    userId: challenge.userId,
    req,
    pairLimit: MAX_PAIR_ATTEMPTS,
    accountLimit: MAX_ACCT_ATTEMPTS,
    windowMs: WINDOW_MS,
    unavailableMessage: "MFA verification is temporarily unavailable. Please try again shortly.",
  });
  if (!gate.allowed) return gate.response;

  const body = await readBoundedJsonOrThrow(req).catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return mfaFail("A valid MFA code is required.", ["mfa_code_required"], 422);
  }

  if (
    typeof (db as { setting?: { findUnique?: unknown } }).setting?.findUnique === "function" &&
    (await isMfaChallengeUsed(challenge.challengeId))
  ) {
    const res = mfaFail("MFA challenge already used. Sign in again.", ["mfa_challenge_invalid"], 401);
    clearMfaChallengeCookie(res);
    return res;
  }

  const user = await db.user.findUnique({
    where: { id: challenge.userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      status: true,
      passwordHash: true,
      sessionVersion: true,
      mfaEnabled: true,
      mfaSecretEncrypted: true,
      mfaRecoveryCodesHash: true,
      mfaLastUsedStep: true,
    },
  });
  if (!user || user.status !== "active") {
    const res = mfaFail("MFA challenge is invalid.", ["mfa_challenge_invalid"], 401);
    clearMfaChallengeCookie(res);
    return res;
  }
  const role = normalizeRole(user.role);
  if (!isMfaPrivilegedRole(role) || role !== challenge.role) {
    const res = mfaFail("MFA challenge is invalid.", ["mfa_challenge_invalid"], 401);
    clearMfaChallengeCookie(res);
    return res;
  }
  if (
    challenge.pwdStamp !== undefined &&
    (!user.passwordHash || challenge.pwdStamp !== passwordStamp(user.passwordHash))
  ) {
    const res = mfaFail("MFA challenge expired. Sign in again.", ["mfa_challenge_invalid"], 401);
    clearMfaChallengeCookie(res);
    return res;
  }
  if (
    challenge.sessionVersion !== undefined &&
    challenge.sessionVersion !== user.sessionVersion
  ) {
    const res = mfaFail("MFA challenge expired. Sign in again.", ["mfa_challenge_invalid"], 401);
    clearMfaChallengeCookie(res);
    return res;
  }

  const code = parsed.data.code;
  const auditIp = auditIpHash(req);
  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);

  const recordFailureAndReject = async () => {
    const count = recordMfaFailure({
      store: attempts,
      pairKey: gate.pairKey,
      acctKey: gate.acctKey,
      pairMax: MAX_PAIR_ATTEMPTS,
      acctMax: MAX_ACCT_ATTEMPTS,
      windowMs: WINDOW_MS,
      lockMs: LOCK_MS,
    });
    try {
      await db.auditLog.create({
        data: {
          actorId: user.id,
          action: "auth.mfa_challenge_failed",
          resource: "user",
          resourceId: user.id,
          meta: JSON.stringify({ attempt: count, role }),
          ipHash: auditIp,
        },
      });
    } catch { /* audit logging is best-effort */ }
    return mfaFail("Invalid MFA code.", ["mfa_invalid"], 401);
  };

  // Legacy `Setting` (`mfa_totp:admin:<id>`) compatibility & atomic migration to `User` columns.
  if (challenge.source === "legacy_setting" && !user.mfaEnabled) {
    try {
      const verifiedBy = await db.$transaction(async (tx) => {
        const unused = await consumeMfaChallengeOnce(challenge.challengeId, tx);
        if (!unused) {
          throw new ChallengeAbortError(401, "mfa_challenge_invalid", "MFA challenge already used. Sign in again.", true);
        }
        let migratedEnc = "";
        let migratedStep: number | null = null;
        let migratedRecovery: string[] = [];
        const factor = await updateMfaRecordAtomic<
          { ok: false; status: number; code: string; message: string } | { ok: true; method: "totp" | "recovery" }
        >(
          "admin",
          user.id,
          (record) => {
            if (!record.enabled) {
              return { commit: false, result: { ok: false, status: 401, code: "mfa_challenge_invalid", message: "MFA challenge is invalid." } };
            }
            const remaining = consumeRecoveryCode(record, code);
            if (remaining !== null) {
              migratedEnc = record.enc;
              migratedStep = record.lastCounter >= 0 ? record.lastCounter : null;
              migratedRecovery = remaining;
              return { commit: true, next: { ...record, recoveryHashes: remaining }, result: { ok: true, method: "recovery" } };
            }
            let plain: string;
            try {
              plain = decryptTotpSecret(record.enc);
            } catch {
              return { commit: false, result: { ok: false, status: 503, code: "mfa_unavailable", message: "MFA configuration unavailable. Contact an administrator." } };
            }
            const detail = verifyTotpDetailed(plain, code);
            if (!detail.ok || detail.matchedStep === null || detail.matchedStep <= record.lastCounter) {
              return { commit: false, result: { ok: false, status: 401, code: "mfa_invalid", message: "Invalid MFA code." } };
            }
            let nextEnc = record.enc;
            try {
              if (needsMfaReencryption(record.enc)) nextEnc = reencryptTotpSecret(record.enc);
            } catch {
              // Keep existing encrypted value if active key migration is unavailable.
            }
            migratedEnc = nextEnc;
            migratedStep = detail.matchedStep;
            migratedRecovery = record.recoveryHashes ?? [];
            return { commit: true, next: { ...record, enc: nextEnc, lastCounter: detail.matchedStep }, result: { ok: true, method: "totp" } };
          },
          { tx },
        );
        if (factor.status === "corrupt") {
          throw new ChallengeAbortError(503, "mfa_unavailable", "MFA configuration unavailable. Contact an administrator.");
        }
        if (factor.status === "none") {
          throw new ChallengeAbortError(401, "mfa_challenge_invalid", "MFA challenge is invalid.", true);
        }
        if (factor.status === "conflict") {
          throw new ChallengeAbortError(409, "mfa_conflict", "Concurrent verification detected. Please retry.");
        }
        if (!factor.result.ok) {
          throw new ChallengeAbortError(factor.result.status, factor.result.code, factor.result.message);
        }

        // Atomically promote verified legacy record into canonical `User` columns.
        const changed = await tx.user.updateMany({
          where: {
            id: user.id,
            role: user.role,
            status: "active",
            passwordHash: user.passwordHash,
            sessionVersion: user.sessionVersion,
          },
          data: {
            mfaEnabled: true,
            mfaSecretEncrypted: migratedEnc,
            mfaRecoveryCodesHash: serializeRecoveryCodeHashes(migratedRecovery),
            mfaEnrolledAt: new Date(),
            ...(migratedStep !== null ? { mfaLastUsedStep: migratedStep } : {}),
            lastLoginAt: new Date(),
          },
        });
        if (changed.count !== 1) {
          throw new ChallengeAbortError(401, "mfa_session_failed", "MFA verification could not be completed.", true);
        }
        await tx.setting.deleteMany({
          where: { key: { in: [`mfa_totp:admin:${user.id}`, `mfa_totp_pending:admin:${user.id}`] } },
        });
        await tx.adminSession.create({ data: { id: sessionId, userId: user.id, expiresAt } });
        return factor.result.method;
      });

      attempts.delete(gate.pairKey);
      const token = await createToken(user.id, role, {
        email: user.email,
        name: user.name,
        sessionId,
        sessionVersion: user.sessionVersion ?? undefined,
      });
      await setSessionCookie(token);
      await db.auditLog
        .create({
          data: {
            actorId: user.id,
            action: verifiedBy === "recovery" ? "auth.mfa_recovery_used" : "auth.mfa_verified",
            resource: "user",
            resourceId: user.id,
            meta: JSON.stringify({ role, method: verifiedBy, migratedLegacy: true }),
            ipHash: auditIp,
          },
        })
        .catch(() => {});
      const res = mfaOk(
        {
          user: { id: user.id, email: user.email, name: user.name, role },
          expiresAt: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
          mfaVerified: true,
        },
        "MFA verified. Signed in.",
      );
      clearMfaChallengeCookie(res);
      return res;
    } catch (err) {
      if (err instanceof ChallengeAbortError) {
        if (err.code === "mfa_invalid") return recordFailureAndReject();
        const res = mfaFail(err.message, [err.code], err.status);
        if (err.clearCookie) clearMfaChallengeCookie(res);
        return res;
      }
      throw err;
    }
  }

  // Canonical `User` columns path.
  if (!user.mfaEnabled) {
    const res = mfaFail("MFA challenge is invalid.", ["mfa_challenge_invalid"], 401);
    clearMfaChallengeCookie(res);
    return res;
  }

  let secretPlain: string | null = null;
  let secretCorrupt = false;
  if (!user.mfaSecretEncrypted) {
    secretCorrupt = true;
  } else {
    try {
      secretPlain = decryptTotpSecret(user.mfaSecretEncrypted);
    } catch {
      secretCorrupt = true;
    }
  }

  let verifiedBy: "totp" | "recovery" | null = null;
  let updatedRecoveryHashes: string[] | null = null;
  let usedStep: number | null = null;

  if (secretPlain) {
    const detail = verifyTotpDetailed(secretPlain, code);
    const lastStep = typeof user.mfaLastUsedStep === "number" ? user.mfaLastUsedStep : null;
    if (detail.ok && detail.matchedStep !== null && (lastStep === null || detail.matchedStep > lastStep)) {
      verifiedBy = "totp";
      usedStep = detail.matchedStep;
    }
  }

  if (!verifiedBy) {
    const hashes = parseRecoveryCodeHashes(user.mfaRecoveryCodesHash);
    const recovery = verifyAndConsumeRecoveryCode(hashes, code);
    if (recovery.ok) {
      verifiedBy = "recovery";
      updatedRecoveryHashes = recovery.remainingHashes;
    }
  }

  if (!verifiedBy) {
    if (secretCorrupt) {
      return mfaFail("MFA configuration unavailable. Contact an administrator.", ["mfa_unavailable"], 503);
    }
    return recordFailureAndReject();
  }

  let upgradedSecret: string | undefined;
  if (user.mfaSecretEncrypted && !secretCorrupt) {
    try {
      if (needsMfaReencryption(user.mfaSecretEncrypted)) {
        upgradedSecret = reencryptTotpSecret(user.mfaSecretEncrypted);
      }
    } catch {
      // Keep existing ciphertext if re-encryption is unavailable.
    }
  }

  try {
    const issued = await db.$transaction(async (tx) => {
      if (typeof (tx as { setting?: { create?: unknown } }).setting?.create === "function") {
        const unused = await consumeMfaChallengeOnce(challenge.challengeId, tx);
        if (!unused) {
          throw new ChallengeAbortError(401, "mfa_challenge_invalid", "MFA challenge already used. Sign in again.", true);
        }
      }
      const changed = await tx.user.updateMany({
        where: {
          id: user.id,
          role: user.role,
          status: "active",
          passwordHash: user.passwordHash,
          sessionVersion: user.sessionVersion,
          ...(usedStep !== null
            ? { OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: usedStep } }] }
            : {}),
          ...(updatedRecoveryHashes !== null
            ? { mfaRecoveryCodesHash: user.mfaRecoveryCodesHash }
            : {}),
        },
        data: {
          ...(usedStep !== null ? { mfaLastUsedStep: usedStep } : {}),
          ...(updatedRecoveryHashes !== null
            ? { mfaRecoveryCodesHash: serializeRecoveryCodeHashes(updatedRecoveryHashes) }
            : {}),
          ...(upgradedSecret ? { mfaSecretEncrypted: upgradedSecret } : {}),
          lastLoginAt: new Date(),
        },
      });
      if (changed.count !== 1) return false;
      await tx.adminSession.create({ data: { id: sessionId, userId: user.id, expiresAt } });
      return true;
    });
    if (!issued) {
      return mfaFail("MFA verification could not be completed.", ["mfa_session_failed"], 401);
    }
  } catch (err) {
    if (err instanceof ChallengeAbortError) {
      const res = mfaFail(err.message, [err.code], err.status);
      if (err.clearCookie) clearMfaChallengeCookie(res);
      return res;
    }
    throw err;
  }

  attempts.delete(gate.pairKey);
  const token = await createToken(user.id, role, {
    email: user.email,
    name: user.name,
    sessionId,
    sessionVersion: user.sessionVersion ?? undefined,
  });
  await setSessionCookie(token);

  try {
    await db.auditLog.create({
      data: {
        actorId: user.id,
        action: verifiedBy === "recovery" ? "auth.mfa_recovery_used" : "auth.mfa_verified",
        resource: "user",
        resourceId: user.id,
        meta: JSON.stringify({ role, method: verifiedBy }),
        ipHash: auditIp,
      },
    });
  } catch { /* audit logging is best-effort */ }

  const res = mfaOk(
    {
      user: { id: user.id, email: user.email, name: user.name, role },
      expiresAt: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
      mfaVerified: true,
    },
    "MFA verified. Signed in.",
  );
  clearMfaChallengeCookie(res);
  return res;
});
