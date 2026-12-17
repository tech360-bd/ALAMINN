import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/session";
import { verifyPasswordWithDummy } from "@/lib/auth/password";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { rateLimit, rateLimitKey } from "@/lib/auth/ratelimit";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  getMfaRecord,
  hashRecoveryCode,
  MfaCorruptError,
  otpauthUrl,
  savePendingMfaRecord,
  updateMfaRecordAtomic,
  verifyTotp,
  type MfaKind,
} from "@/lib/auth/mfa";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    password: z.string().min(1).max(200).optional(),
    currentCode: z.string().min(6).max(8).optional(),
  })
  .optional();

/** Resolve whether the signed-in account is a StaffAccount or an admin User. */
export async function resolveMfaKind(accountId: string): Promise<MfaKind | null> {
  const staff = await db.staffAccount.findUnique({ where: { id: accountId }, select: { id: true } });
  if (staff) return "staff";
  const admin = await db.user.findUnique({ where: { id: accountId }, select: { id: true } });
  return admin ? "admin" : null;
}

/**
 * POST /api/auth/mfa/setup — start TOTP enrollment (or re-enrollment) for the signed-in account.
 *
 * Security:
 * - Writes the unverified secret to a separate pending record so an already-enabled
 *   MFA factor is NEVER weakened or disabled before the new code is verified.
 * - If MFA is already enabled, starting re-enrollment requires password OR current TOTP verification.
 * - Rate-limited by both IP and account id.
 */
export async function POST(req: NextRequest) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const ip = rateLimitKey(req);
  const ipRl = rateLimit({ key: `mfa-setup:ip:${ip}`, limit: 15, windowMs: 60 * 60_000 });
  const acctRl = rateLimit({ key: `mfa-setup:acct:${session.accountId}`, limit: 5, windowMs: 60 * 60_000 });
  if (!ipRl.ok || !acctRl.ok) {
    return NextResponse.json({ error: "Too many enrollment attempts. Try again later." }, { status: 429 });
  }

  const rawBody = await readBoundedJsonOrThrow(req).catch(() => ({}));
  const parsed = bodySchema.safeParse(rawBody && typeof rawBody === "object" ? rawBody : {});
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const kind = await resolveMfaKind(session.accountId);
  if (!kind) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  if (kind === "admin") {
    return NextResponse.json(
      { error: "Admin accounts must enroll MFA via /api/v1/auth/mfa/setup" },
      { status: 403 },
    );
  }

  let existing;
  try {
    existing = await getMfaRecord(kind, session.accountId);
  } catch (err) {
    if (err instanceof MfaCorruptError) {
      return NextResponse.json({ error: "MFA state is unavailable. Contact an administrator." }, { status: 503 });
    }
    throw err;
  }

  // Re-enrollment over an active MFA factor requires strong re-authentication.
  if (existing?.enabled) {
    const providedPassword = parsed.data?.password;
    const providedCode = parsed.data?.currentCode;
    if (!providedPassword && !providedCode) {
      return NextResponse.json(
        { error: "Current password or TOTP code is required to reconfigure enabled MFA" },
        { status: 403 },
      );
    }

    let verified = false;
    if (providedPassword) {
      const passwordHash =
        kind === "staff"
          ? (await db.staffAccount.findUnique({ where: { id: session.accountId }, select: { passwordHash: true } }))?.passwordHash
          : (await db.user.findUnique({ where: { id: session.accountId }, select: { passwordHash: true } }))?.passwordHash;
      verified = await verifyPasswordWithDummy(providedPassword, passwordHash).catch(() => false);
    }
    if (!verified && providedCode) {
      let secretPlain: string;
      try {
        secretPlain = decryptTotpSecret(existing.enc);
      } catch {
        return NextResponse.json({ error: "MFA secret could not be verified" }, { status: 503 });
      }
      const stepResult = await updateMfaRecordAtomic(kind, session.accountId, (record) => {
        if (!record.enabled) return { commit: false, result: false };
        const counter = verifyTotp(secretPlain, providedCode);
        if (counter === null || counter <= record.lastCounter) {
          return { commit: false, result: false };
        }
        return { commit: true, next: { ...record, lastCounter: counter }, result: true };
      });
      if (stepResult.status === "ok" && stepResult.committed) {
        verified = stepResult.result;
      } else if (stepResult.status === "corrupt") {
        return NextResponse.json({ error: "MFA state is unavailable. Contact an administrator." }, { status: 503 });
      }
    }
    if (!verified) {
      return NextResponse.json({ error: "Re-authentication failed" }, { status: 401 });
    }
  }

  const secret = generateTotpSecret();
  const recoveryCodes = generateRecoveryCodes(8);
  await savePendingMfaRecord(kind, session.accountId, {
    enc: encryptTotpSecret(secret),
    enabled: false,
    lastCounter: -1,
    recoveryHashes: recoveryCodes.map(hashRecoveryCode),
  });
  await db.uciAuditLog
    .create({
      data: {
        actor: session.email,
        action: existing?.enabled ? "auth.mfa_reenroll_started" : "auth.mfa_setup_started",
        entity: "Mfa",
        entityId: session.accountId,
        detail: JSON.stringify({ kind, ip }),
      },
    })
    .catch(() => {});

  // recoveryCodes are shown exactly once here; only their hashes are stored.
  return NextResponse.json({ secret, otpauthUrl: otpauthUrl(session.email, secret), kind, recoveryCodes });
}
