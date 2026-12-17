import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/session";
import { verifyPasswordWithDummy } from "@/lib/auth/password";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { rateLimit, rateLimitKey } from "@/lib/auth/ratelimit";
import {
  decryptTotpSecret,
  generateRecoveryCodes,
  getMfaRecord,
  hashRecoveryCode,
  MfaCorruptError,
  updateMfaRecordAtomic,
  verifyTotp,
} from "@/lib/auth/mfa";
import { resolveMfaKind } from "@/app/api/auth/mfa/setup/route";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  password: z.string().min(1).max(200).optional(),
  code: z.string().min(6).max(8).optional(),
});

/**
 * POST /api/auth/mfa/recovery — rotate one-time recovery codes.
 * Requires an active MFA record AND re-authentication (current password or TOTP code).
 * Old codes stop working immediately; new codes are returned once (only hashes are stored).
 */
export async function POST(req: NextRequest) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const ip = rateLimitKey(req);
  const ipRl = rateLimit({ key: `mfa-recovery-rotate:ip:${ip}`, limit: 10, windowMs: 60 * 60_000 });
  const acctRl = rateLimit({ key: `mfa-recovery-rotate:acct:${session.accountId}`, limit: 3, windowMs: 60 * 60_000 });
  if (!ipRl.ok || !acctRl.ok) {
    return NextResponse.json({ error: "Too many rotation attempts. Try again later." }, { status: 429 });
  }

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success || (!parsed.data.password && !parsed.data.code)) {
    return NextResponse.json(
      { error: "Current password or TOTP code is required to rotate recovery codes" },
      { status: 403 },
    );
  }

  const kind = await resolveMfaKind(session.accountId);
  if (!kind) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  if (kind === "admin") {
    return NextResponse.json(
      { error: "Admin accounts must manage MFA recovery codes via /api/v1/auth/mfa/recovery/regenerate" },
      { status: 403 },
    );
  }

  let record;
  try {
    record = await getMfaRecord(kind, session.accountId);
  } catch (err) {
    if (err instanceof MfaCorruptError) {
      return NextResponse.json({ error: "MFA state is unavailable. Contact an administrator." }, { status: 503 });
    }
    throw err;
  }
  if (!record?.enabled) return NextResponse.json({ error: "MFA is not enabled for this account" }, { status: 400 });

  const recoveryCodes = generateRecoveryCodes(8);
  const nextHashes = recoveryCodes.map(hashRecoveryCode);

  if (parsed.data.password) {
    const passwordHash =
      kind === "staff"
        ? (await db.staffAccount.findUnique({ where: { id: session.accountId }, select: { passwordHash: true } }))?.passwordHash
        : (await db.user.findUnique({ where: { id: session.accountId }, select: { passwordHash: true } }))?.passwordHash;
    const ok = await verifyPasswordWithDummy(parsed.data.password, passwordHash).catch(() => false);
    if (!ok) return NextResponse.json({ error: "Re-authentication failed" }, { status: 401 });

    const rotated = await updateMfaRecordAtomic(kind, session.accountId, (current) => {
      if (!current.enabled) return { commit: false, result: false };
      return { commit: true, next: { ...current, recoveryHashes: nextHashes }, result: true };
    });
    if (rotated.status !== "ok" || !rotated.committed) {
      return NextResponse.json({ error: "Could not rotate recovery codes. Please retry." }, { status: 409 });
    }
  } else {
    const code = parsed.data.code as string;
    let secretPlain: string;
    try {
      secretPlain = decryptTotpSecret(record.enc);
    } catch {
      return NextResponse.json({ error: "MFA secret could not be verified" }, { status: 503 });
    }
    const rotated = await updateMfaRecordAtomic(kind, session.accountId, (current) => {
      if (!current.enabled) return { commit: false, result: false };
      const counter = verifyTotp(secretPlain, code);
      if (counter === null || counter <= current.lastCounter) {
        return { commit: false, result: false };
      }
      return { commit: true, next: { ...current, lastCounter: counter, recoveryHashes: nextHashes }, result: true };
    });
    if (rotated.status === "corrupt") {
      return NextResponse.json({ error: "MFA state is unavailable. Contact an administrator." }, { status: 503 });
    }
    if (rotated.status !== "ok" || !rotated.committed) {
      return NextResponse.json({ error: "Invalid or already-used code" }, { status: 401 });
    }
  }

  await db.uciAuditLog
    .create({
      data: {
        actor: session.email,
        action: "auth.mfa_recovery_rotated",
        entity: "Mfa",
        entityId: session.accountId,
        detail: JSON.stringify({ kind, ip }),
      },
    })
    .catch(() => {});
  return NextResponse.json({ recoveryCodes });
}
