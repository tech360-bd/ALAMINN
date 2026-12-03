import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { getExecutiveOverview } from "@/lib/command-center/overview";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/executive-overview
 *
 * Authenticated, DB-backed counters for the fourteen workspaces that report
 * to the Executive Overview. No provider is contacted, no credential is
 * returned, and a counter the caller's role may not see is omitted.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "dashboard.view");
  if (guard.denied) return guard.response;

  try {
    const overview = await getExecutiveOverview(guard.session.role, guard.session.userId);
    return NextResponse.json(
      {
        success: true,
        message: "Executive overview loaded.",
        data: overview,
        meta: {},
        errors: [],
      },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (e) {
    return NextResponse.json(
      {
        success: false,
        message: "Unable to load the executive overview.",
        data: null,
        meta: {},
        errors: [serverErrorId(e, "v1/admin/executive-overview")],
      },
      { status: 503 }
    );
  }
}
