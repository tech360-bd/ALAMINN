/**
 * Newsletter verification endpoint.
 * GET /api/v1/newsletter/verify?token=xxx
 * Confirms a subscriber's email, rotates to a fresh 64-hex unsubscribe token,
 * sends a welcome email, and redirects to `/?verified=1#newsletter`.
 */
import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendTransactional } from "@/lib/email";
import { env } from "@/lib/env";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  if (!token || !/^[a-f0-9]{32,64}$/i.test(token)) {
    return NextResponse.redirect(
      `${env().siteUrl}/?verified=0&error=invalid_token#newsletter`,
    );
  }

  try {
    const sub = await db.newsletterSubscriber.findFirst({
      where: { token, status: "pending" },
    });
    if (!sub) {
      return NextResponse.redirect(
        `${env().siteUrl}/?verified=0&error=not_found#newsletter`,
      );
    }

    const unsubscribeToken = randomBytes(32).toString("hex");
    await db.newsletterSubscriber.update({
      where: { id: sub.id },
      data: { status: "confirmed", token: unsubscribeToken },
    });

    await db.auditLog.create({
      data: {
        action: "newsletter.confirmed",
        resource: "newsletter",
        resourceId: sub.id,
        meta: JSON.stringify({ email: sub.email }),
      },
    });

    await sendTransactional(
      "newsletterWelcome",
      { name: sub.name, email: sub.email },
      { to: sub.email, triggeredBy: "newsletter.confirmed" },
    ).catch(() => null);

    return NextResponse.redirect(`${env().siteUrl}/?verified=1#newsletter`);
  } catch (e) {
    console.error("[newsletter/verify] error", e);
    return NextResponse.redirect(
      `${env().siteUrl}/?verified=0&error=server#newsletter`,
    );
  }
}
