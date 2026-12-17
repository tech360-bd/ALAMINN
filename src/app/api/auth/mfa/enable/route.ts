import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/session";
import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { rateLimit, rateLimitKey } from "@/lib/auth/ratelimit";
import {
  clearPendingMfaRecord,
  decryptTotpSecret,
  getMfaRecord,
  getPendingMfaRecord,
  MfaCorruptError,
  saveMfaRecord,
  verifyTotp,
} from "@/lib/auth/mfa";
import { resolveMfaKind } from "@/app/api/auth/mfa/setup/route";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ code: z.string().min(6).max(8) });

/** POST /api/auth/mfa/enable — confirm a TOTP code to activate pending MFA for the signed-in account. */
export async function POST(req: NextRequest) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const ip = rateLimitKey(req);
  const ipRl = rateLimit({ key: `mfa-enable:ip:${ip}`, limit: 20, windowMs: 15 * 60_000 });
  const acctRl = rateLimit({ key: `mfa-enable:acct:${session.accountId}`, limit: 10, windowMs: 15 * 60_000 });
  if (!ipRl.ok || !acctRl.ok) {
    return NextResponse.json({ error: "Too many verification attempts. Try again later." }, { status: 429 });
  }

  const parsed = bodySchema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "A 6-digit code is required" }, { status: 400 });

  const kind = await resolveMfaKind(session.accountId);
  if (!kind) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  if (kind === "admin") {
    return NextResponse.json(
      { error: "Admin accounts must enable MFA via /api/v1/auth/mfa/confirm" },
      { status: 403 },
    );
  }

  let pending;
  let existing;
  try {
    pending = await getPendingMfaRecord(kind, session.accountId);
    existing = await getMfaRecord(kind, session.accountId);
  } catch (err) {
    if (err instanceof MfaCorruptError) {
      return NextResponse.json({ error: "MFA state is unavailable. Contact an administrator." }, { status: 503 });
    }
    throw err;
  }

  // Prefer the isolated pending record; accept legacy disabled active rows for upgrade continuity.
  const target = pending ?? (existing && !existing.enabled ? existing : null);
  if (!target) return NextResponse.json({ error: "Start MFA setup first" }, { status: 400 });

  let secretPlain: string;
  try {
    secretPlain = decryptTotpSecret(target.enc);
  } catch {
    return NextResponse.json({ error: "Pending MFA secret could not be decrypted. Start setup again." }, { status: 503 });
  }

  const counter = verifyTotp(secretPlain, parsed.data.code);
  if (counter === null || counter <= target.lastCounter) {
    return NextResponse.json({ error: "Invalid or already-used code" }, { status: 400 });
  }

  const wasReplacingActive = Boolean(existing?.enabled);
  if (wasReplacingActive) {
    // Revoke every other session when rotating an already-active MFA factor.
    if (kind === "staff") {
      await db.staffSession.deleteMany({
        where: { accountId: session.accountId, id: { not: session.sessionId } },
      });
    } else {
      await db.adminSession.deleteMany({
        where: { userId: session.accountId, id: { not: session.sessionId } },
      });
    }
  }

  await saveMfaRecord(kind, session.accountId, {
    enc: target.enc,
    enabled: true,
    lastCounter: counter,
    recoveryHashes: target.recoveryHashes ?? [],
  });
  await clearPendingMfaRecord(kind, session.accountId);

  await db.uciAuditLog
    .create({
      data: {
        actor: session.email,
        action: wasReplacingActive ? "auth.mfa_rotated" : "auth.mfa_enabled",
        entity: "Mfa",
        entityId: session.accountId,
        detail: JSON.stringify({ kind, ip }),
      },
    })
    .catch(() => {});
  return NextResponse.json({ ok: true, mfaEnabled: true });
}
