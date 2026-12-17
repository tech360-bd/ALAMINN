import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { z } from "zod";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { createToken, requireAuth, setSessionCookie, TOKEN_TTL_SECONDS, verifyPasswordWithDummy } from "@/lib/auth";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import {
  decryptTotpSecret,
  parseRecoveryCodeHashes,
  serializeRecoveryCodeHashes,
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
  password: z.string().min(1).max(200),
  code: z.string().trim().min(6).max(64),
});

const attempts = new BoundedRateLimitMap(5000);
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  if (!isMfaPrivilegedRole(auth.user.role)) {
    return mfaFail("Only SUPER_ADMIN and OWNER accounts can revoke MFA-protected sessions.", ["forbidden"], 403);
  }

  const gate = await checkMfaAttemptGate({
    store: attempts,
    scope: "mfa-session-revoke",
    userId: auth.user.userId,
    req,
    pairLimit: 10,
    accountLimit: 15,
    windowMs: WINDOW_MS,
    unavailableMessage: "Session revocation is temporarily unavailable.",
  });
  if (!gate.allowed) return gate.response;

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return mfaFail("Password and current MFA code are required.", ["invalid_request"], 422);

  const user = await db.user.findUnique({
    where: { id: auth.user.userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      status: true,
      sessionVersion: true,
      passwordHash: true,
      mfaEnabled: true,
      mfaSecretEncrypted: true,
      mfaRecoveryCodesHash: true,
      mfaLastUsedStep: true,
    },
  });
  if (!user || user.status !== "active" || !isMfaPrivilegedRole(user.role) || !user.mfaEnabled) {
    return mfaFail(
      "Session revocation requires an active SUPER_ADMIN or OWNER account with MFA enabled.",
      ["forbidden"],
      403,
    );
  }

  const passwordOk = await verifyPasswordWithDummy(parsed.data.password, user.passwordHash);
  if (!passwordOk) {
    recordMfaFailure({
      store: attempts,
      pairKey: gate.pairKey,
      acctKey: gate.acctKey,
      pairMax: 5,
      acctMax: 10,
      windowMs: WINDOW_MS,
      lockMs: LOCK_MS,
    });
    return mfaFail("Password verification failed.", ["invalid_password"], 401);
  }

  let secret: string | null = null;
  let secretCorrupt = false;
  if (!user.mfaSecretEncrypted) {
    secretCorrupt = true;
  } else {
    try {
      secret = decryptTotpSecret(user.mfaSecretEncrypted);
    } catch {
      secretCorrupt = true;
    }
  }

  let verifiedBy: "totp" | "recovery" | null = null;
  let usedStep: number | null = null;
  let updatedRecoveryHashes: string[] | null = null;
  if (secret) {
    const detail = verifyTotpDetailed(secret, parsed.data.code);
    const lastStep = typeof user.mfaLastUsedStep === "number" ? user.mfaLastUsedStep : null;
    if (detail.ok && detail.matchedStep !== null && (lastStep === null || detail.matchedStep > lastStep)) {
      verifiedBy = "totp";
      usedStep = detail.matchedStep;
    }
  }
  if (!verifiedBy) {
    const recovery = verifyAndConsumeRecoveryCode(parseRecoveryCodeHashes(user.mfaRecoveryCodesHash), parsed.data.code);
    if (recovery.ok) {
      verifiedBy = "recovery";
      updatedRecoveryHashes = recovery.remainingHashes;
    }
  }
  if (!verifiedBy) {
    if (secretCorrupt) {
      return mfaFail("MFA configuration unavailable. Contact an administrator.", ["mfa_unavailable"], 503);
    }
    recordMfaFailure({
      store: attempts,
      pairKey: gate.pairKey,
      acctKey: gate.acctKey,
      pairMax: 5,
      acctMax: 10,
      windowMs: 10 * 60_000,
      lockMs: LOCK_MS,
    });
    return mfaFail("Invalid MFA code.", ["mfa_invalid"], 401);
  }
  attempts.delete(gate.pairKey);

  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);
  const nextSessionVersion = (user.sessionVersion ?? 1) + 1;
  await db.$transaction(async (tx) => {
    await tx.adminSession.deleteMany({ where: { userId: user.id } });
    await tx.user.update({
      where: { id: user.id },
      data: {
        sessionVersion: nextSessionVersion,
        ...(usedStep !== null ? { mfaLastUsedStep: usedStep } : {}),
        ...(updatedRecoveryHashes !== null
          ? { mfaRecoveryCodesHash: serializeRecoveryCodeHashes(updatedRecoveryHashes) }
          : {}),
      },
    });
    await tx.adminSession.create({ data: { id: sessionId, userId: user.id, expiresAt } });
  });

  const token = await createToken(user.id, user.role, {
    email: user.email,
    name: user.name,
    sessionId,
    sessionVersion: nextSessionVersion,
  });
  await setSessionCookie(token);

  try {
    await db.auditLog.create({
      data: {
        actorId: user.id,
        action: "auth.sessions_revoked",
        resource: "user",
        resourceId: user.id,
        meta: JSON.stringify({ role: user.role, method: verifiedBy, scope: "all_sessions_rotated" }),
        ipHash: auditIpHash(req),
      },
    });
  } catch {}

  return mfaOk({ sessionRotated: true }, "All admin sessions were revoked. Current session was reissued.");
}
