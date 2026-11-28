import { NextResponse, type NextRequest } from "next/server";
import { verifyCronAuth } from "@/lib/cron-auth";
import { processAgentWorkflowQueue } from "@/lib/agent/workflow-queue";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Drain one durable AI workflow job and reconcile expired worker leases.
 * Schedule every minute with the existing CRON_SECRET header. Provider calls
 * run only here after authentication; generated output still requires review.
 */
export async function GET(request: NextRequest) {
  const auth = verifyCronAuth(request);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, message: "Unauthorized", data: null, meta: {}, errors: [auth.error] },
      { status: auth.status, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const result = await processAgentWorkflowQueue({ limit: 1 });
    return NextResponse.json({
      success: true,
      message: "Agent workflow queue checked.",
      data: result,
      meta: { ranAt: new Date().toISOString() },
      errors: [],
    }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({
      success: false,
      message: "Agent workflow queue processing failed. No result was acknowledged.",
      data: null,
      meta: { ranAt: new Date().toISOString() },
      errors: ["agent_workflow_queue_failed"],
    }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
