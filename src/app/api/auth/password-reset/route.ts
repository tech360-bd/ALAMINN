import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { hashResetCode, newResetCode } from "@/lib/auth/session";
import { rateLimitKey } from "@/lib/auth/ratelimit";
import { consumeCriticalRateLimit } from "@/lib/security/rate-limit-distributed";
import { isEmailConfigured, sendEmail } from "@/lib/email/transport";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, validatePassword } from "@/lib/auth/password-policy";

export const dynamic = "force-dynamic";

const emailSchema = z.string().trim().email().max(191).transform((email) => email.toLowerCase());
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("request"), email: emailSchema }),
  z.object({ action: z.literal("confirm"), email: emailSchema, code: z.string().regex(/^\d{6}$/), newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH) }),
]);
const TTL = 15 * 60_000;
const generic = { ok: true, message: "If the account is eligible, a code will be sent to the registered inbox." };
const headers = { "Cache-Control": "no-store" };

export async function POST(req: NextRequest) {
  const parsed = schema.safeParse(await readBoundedJsonOrThrow(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid password reset request" }, { status: 400, headers });
  const input = parsed.data;
  const ip = rateLimitKey(req);
  const limit = input.action === "request" ? 5 : 10;
  for (const key of [`pwreset:${input.action}:ip:${ip}`, `pwreset:${input.action}:email:${input.email}`]) {
    const distributed = await consumeCriticalRateLimit({ key, limit, windowMs: TTL });
    if (!distributed.allowed) {
      return NextResponse.json(
        { error: distributed.degraded ? "Password reset is temporarily unavailable. Please try again shortly." : "Too many attempts. Try again later." },
        { status: distributed.degraded ? 503 : 429, headers: { ...headers, "Retry-After": String(distributed.retryAfterSec) } }
      );
    }
  }

  if (input.action === "request" && !isEmailConfigured()) {
    return NextResponse.json({ error: "Self-service password recovery is unavailable. Contact a staff administrator." }, { status: 503, headers });
  }
  const account = await db.staffAccount.findUnique({ where: { email: input.email }, select: { id: true, email: true, isActive: true } });
  if (input.action === "request") {
    const startedAt = Date.now();
    const padTiming = async () => {
      const remaining = 250 - (Date.now() - startedAt);
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
    };
    if (!account?.isActive) {
      await padTiming();
      return NextResponse.json(generic, { headers });
    }
    const code = newResetCode();
    const reset = await db.$transaction(async (tx) => {
      // Serialize requests for this account; concurrent requests cannot leave
      // multiple valid codes behind. Confirmation locks the same row first.
      const active = await tx.staffAccount.updateMany({ where: { id: account.id, isActive: true }, data: { updatedAt: new Date() } });
      if (active.count !== 1) return null;
      await tx.passwordResetCode.deleteMany({ where: { accountId: account.id, usedAt: null } });
      const row = await tx.passwordResetCode.create({ data: { accountId: account.id, codeHash: hashResetCode(account.id, code), expiresAt: new Date(Date.now() + TTL) } });
      await tx.uciAuditLog.create({ data: { actor: account.email, action: "auth.password_reset_requested", entity: "StaffAccount", entityId: account.id } });
      return row;
    });
    if (!reset) {
      await padTiming();
      return NextResponse.json(generic, { headers });
    }
    const result = await sendEmail({
      to: account.email,
      subject: "Staff password reset code",
      text: `Your staff password reset code is ${code}. It expires in 15 minutes. Ignore this email if you did not request a reset.`,
      html: `<p>Your staff password reset code is <strong>${code}</strong>. It expires in 15 minutes.</p><p>Ignore this email if you did not request a reset.</p>`,
    }, { requireDelivery: true });
    if (!result.success || result.provider === "console") {
      await db.passwordResetCode.deleteMany({ where: { id: reset.id, usedAt: null } });
      console.warn("[staff-reset] delivery failed");
    }
    await padTiming();
    return NextResponse.json(generic, { headers });
  }

  const invalid = () => NextResponse.json({ error: "Invalid or expired code" }, { status: 400, headers });
  const pwError = validatePassword(input.newPassword);
  if (pwError) {
    return NextResponse.json({ error: pwError.message }, { status: 400, headers });
  }
  if (!account?.isActive) return invalid();

  // Verify the reset code BEFORE running expensive scrypt password hashing so
  // unauthenticated callers with invalid codes cannot exhaust CPU.
  const nowCheck = new Date();
  const pendingChallenge = await db.passwordResetCode.findFirst({
    where: { accountId: account.id, usedAt: null, expiresAt: { gt: nowCheck }, attempts: { lt: 5 } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (!pendingChallenge) return invalid();
  const expectedPre = Buffer.from(pendingChallenge.codeHash, "hex");
  const presentedPre = Buffer.from(hashResetCode(account.id, input.code), "hex");
  const matchPre = expectedPre.length === presentedPre.length && timingSafeEqual(expectedPre, presentedPre);
  if (!matchPre) {
    await db.passwordResetCode.updateMany({
      where: { id: pendingChallenge.id, usedAt: null, attempts: pendingChallenge.attempts, expiresAt: { gt: nowCheck } },
      data: { attempts: { increment: 1 } },
    });
    return invalid();
  }

  const passwordHash = await hashPassword(input.newPassword);
  const claimed = await db.$transaction(async (tx) => {
    const active = await tx.staffAccount.updateMany({ where: { id: account.id, isActive: true }, data: { updatedAt: new Date() } });
    if (active.count !== 1) return false;
    const now = new Date();
    const challenge = await tx.passwordResetCode.findFirst({
      where: { accountId: account.id, usedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    if (!challenge || challenge.id !== pendingChallenge.id) return false;
    const expected = Buffer.from(challenge.codeHash, "hex");
    const presented = Buffer.from(hashResetCode(account.id, input.code), "hex");
    const match = expected.length === presented.length && timingSafeEqual(expected, presented);
    const codes = await tx.passwordResetCode.updateMany({
      where: { id: challenge.id, usedAt: null, attempts: challenge.attempts, expiresAt: { gt: now } },
      data: { attempts: { increment: 1 }, ...(match ? { usedAt: now } : {}) },
    });
    if (!match || codes.count !== 1) return false;
    await tx.staffAccount.update({ where: { id: account.id }, data: { passwordHash } });
    await tx.staffSession.deleteMany({ where: { accountId: account.id } });
    await tx.uciAuditLog.create({ data: { actor: account.email, action: "auth.password_reset_confirmed", entity: "StaffAccount", entityId: account.id } });
    return true;
  });
  if (!claimed) return invalid();
  return NextResponse.json({ ok: true, message: "Password updated. All sessions were revoked; please sign in again." }, { headers });
}
