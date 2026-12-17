import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { checkAdminRateLimit } from "@/lib/admin-api-server";
import { sameOrigin } from "@/lib/kits/support";
import { rateLimitKey } from "@/lib/auth/ratelimit";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) {
    return NextResponse.json({ success: false, message: "Origin rejected" }, { status: 403 });
  }
  if (!checkAdminRateLimit(`unsubscribe:${rateLimitKey(req)}`, 10).allowed) {
    return NextResponse.json({ success: false, message: "Please wait before retrying." }, { status: 429 });
  }
  const body = await readBoundedJsonOrThrow(req).catch(() => null);
  const parsed = z.object({ token: z.string().regex(/^[a-f0-9]{32,64}$/i) }).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ success: false, message: "Invalid unsubscribe link." }, { status: 400 });
  }
  await db.newsletterSubscriber.updateMany({
    where: { token: parsed.data.token },
    data: { status: "unsubscribed", consent: false },
  });
  return NextResponse.json({
    success: true,
    message:
      "If this subscription exists, it has been unsubscribed. You will no longer receive campaign emails.",
  });
}
