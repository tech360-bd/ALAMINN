import { NextRequest, NextResponse } from "next/server";
import { verifyCronAuth } from "@/lib/cron-auth";
import { processEmailQueue } from "@/lib/kits/email";
import { processOutboundEmailJobs } from "@/lib/email/queue";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const auth = verifyCronAuth(req);
  if (!auth.ok) {
    return NextResponse.json({ success: false, message: auth.error }, { status: auth.status });
  }
  try {
    const [campaigns, outbound] = await Promise.all([
      processEmailQueue(),
      processOutboundEmailJobs({ workerId: "cron:email-queue" }),
    ]);
    return NextResponse.json({
      success: true,
      data: {
        ...campaigns,
        outbound,
      },
      message: campaigns.configured
        ? "Email queue processed."
        : "Email transport not configured; nothing sent.",
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Queue processing failed. Check server logs." },
      { status: 500 },
    );
  }
}
