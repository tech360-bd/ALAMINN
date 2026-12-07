import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { getExecutiveOverview, getWorkspaceOverview } from "@/lib/command-center/overview";
import { serverErrorId } from "@/lib/http/safe-error";
import { WORKSPACES, type WorkspaceId } from "@/components/admin/workspaces";

export const dynamic = "force-dynamic";

/** The fourteen workspaces that report counters; the overview itself has none. */
const REPORTING_IDS = new Set<string>(WORKSPACES.filter((w) => w.id !== "overview").map((w) => w.id));

/**
 * GET /api/v1/admin/executive-overview
 *
 * Authenticated, DB-backed counters for the fourteen workspaces that report
 * to the Executive Overview. No provider is contacted, no credential is
 * returned, and a counter the caller's role may not see is omitted.
 *
 * With `?workspace=<id>` only that workspace is computed, which is what a
 * workspace page requests.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "dashboard.view");
  if (guard.denied) return guard.response;

  const requested = req.nextUrl.searchParams.get("workspace");
  if (requested !== null && !REPORTING_IDS.has(requested)) {
    return NextResponse.json(
      {
        success: false,
        message: "Unknown workspace.",
        data: null,
        meta: {},
        errors: ["unknown_workspace"],
      },
      { status: 400 }
    );
  }

  try {
    const data =
      requested === null
        ? await getExecutiveOverview(guard.session.role, guard.session.userId)
        : {
            generatedAt: new Date().toISOString(),
            workspace: await getWorkspaceOverview(
              guard.session.role,
              guard.session.userId,
              requested as WorkspaceId
            ),
          };
    return NextResponse.json(
      {
        success: true,
        message: "Executive overview loaded.",
        data,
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
