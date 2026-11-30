import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { randomBytes, createHash } from "crypto";
import { sendTransactional } from "@/lib/email";
import { env } from "@/lib/env";
import { withObservability } from "@/lib/observability";
import { getRequestId } from "@/lib/request-context";
import { logger } from "@/lib/logger";
import { clientIp } from "@/lib/auth/ratelimit";

function ok(data: unknown, message = "OK") {
  return NextResponse.json({ success: true, message, data, meta: {}, errors: [] });
}
function fail(message: string, errors: unknown[] = [], status = 400) {
  return NextResponse.json({ success: false, message, data: null, meta: {}, errors }, { status });
}

const MAX_RATE_BUCKETS = 4096;
const rateMap = new Map<string, { count: number; reset: number }>();
function rateLimited(key: string) {
  const now = Date.now();
  const e = rateMap.get(key);
  if (!e || now > e.reset) {
    if (rateMap.size >= MAX_RATE_BUCKETS) {
      const oldestKey = rateMap.keys().next().value;
      if (oldestKey !== undefined) rateMap.delete(oldestKey);
    }
    rateMap.set(key, { count: 1, reset: now + 60_000 });
    return false;
  }
  e.count += 1;
  return e.count > 5;
}

function mergeInterests(existing: string | null | undefined, incoming: string | null): string | null {
  const tags = new Set<string>();
  if (existing) {
    for (const part of existing.split(",")) {
      const clean = part.trim().toLowerCase();
      if (clean) tags.add(clean);
    }
  }
  if (incoming) {
    for (const part of incoming.split(",")) {
      const clean = part.trim().toLowerCase().slice(0, 64);
      if (clean) tags.add(clean);
    }
  }
  return tags.size > 0 ? Array.from(tags).join(",") : null;
}

export const POST = withObservability(async (req: NextRequest) => {
  try {
    const body = await readBoundedJsonOrThrow(req).catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail("Invalid body.");
    const rec = body as Record<string, unknown>;
    const email = typeof rec.email === "string" ? rec.email.trim().toLowerCase() : "";
    const name = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim().slice(0, 160) : null;
    const interest =
      typeof rec.interest === "string" && rec.interest.trim()
        ? rec.interest.trim().toLowerCase().slice(0, 120)
        : Array.isArray(rec.interests)
          ? rec.interests
              .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
              .map((v) => v.trim().toLowerCase())
              .join(",")
              .slice(0, 240) || null
          : null;
    const utmSource =
      typeof rec.utmSource === "string" && rec.utmSource.trim() ? rec.utmSource.trim().slice(0, 120) : null;
    const consent = rec.consent === true || rec.consentConfirmed === true;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail("Valid email required.", ["email_invalid"], 422);
    }
    if (!consent) return fail("Consent required.", ["consent_required"], 422);

    const ip = clientIp(req);
    const hash = createHash("sha256").update(ip).digest("hex").slice(0, 16);
    if (rateLimited(hash)) return fail("Too many requests.", ["rate_limited"], 429);

    const existing = await db.newsletterSubscriber.findUnique({ where: { email } });
    const mergedInterest = mergeInterests(existing?.interest, interest);

    // CRITICAL: Never downgrade an already-confirmed subscriber to "pending" or
    // invalidate their existing unsubscribe token on an unauthenticated duplicate signup.
    if (existing && existing.status === "confirmed") {
      const ensuredToken = existing.token || randomBytes(32).toString("hex");
      const sub = await db.newsletterSubscriber.update({
        where: { id: existing.id },
        data: {
          ...(name ? { name } : {}),
          ...(mergedInterest !== existing.interest ? { interest: mergedInterest } : {}),
          consent: true,
          token: ensuredToken,
        },
      });
      await db.auditLog.create({
        data: {
          action: "newsletter.duplicate_confirmed_preserved",
          resource: "newsletter",
          resourceId: sub.id,
          meta: JSON.stringify({ email, utmSource, interest: mergedInterest }),
          ipHash: hash,
        },
      });
      return ok({ status: "confirmed" }, "Subscription received. Please confirm via email.");
    }

    // Preserve an already-issued pending verification token so duplicate clicks
    // do not invalidate the confirmation link already in flight.
    const token =
      existing && existing.status === "pending" && existing.token && /^[a-f0-9]{32,64}$/i.test(existing.token)
        ? existing.token
        : randomBytes(32).toString("hex");

    const sub = existing
      ? await db.newsletterSubscriber.update({
          where: { id: existing.id },
          data: {
            ...(name ? { name } : {}),
            interest: mergedInterest,
            consent: true,
            status: "pending",
            token,
          },
        })
      : await db.newsletterSubscriber.create({
          data: {
            email,
            name,
            interest: mergedInterest,
            consent: true,
            status: "pending",
            token,
          },
        });

    await db.auditLog.create({
      data: {
        action: "newsletter.subscribed",
        resource: "newsletter",
        resourceId: sub.id,
        meta: JSON.stringify({ email, utmSource, interest: mergedInterest }),
        ipHash: hash,
      },
    });

    const verifyUrl = `${env().siteUrl}/api/v1/newsletter/verify?token=${token}`;
    await sendTransactional(
      "newsletterVerification",
      { email, verifyUrl },
      { to: email, ipHash: hash, triggeredBy: "newsletter.subscribed" },
    ).catch(() => null);

    return ok({ status: sub.status }, "Subscription received. Please confirm via email.");
  } catch (e) {
    const errorId = getRequestId() ?? undefined;
    logger.error("newsletter.subscribe_failed", { error: e });
    return NextResponse.json(
      {
        success: false,
        message: "Internal error.",
        data: null,
        meta: errorId ? { errorId } : {},
        errors: ["server_error"],
      },
      { status: 500 },
    );
  }
});
