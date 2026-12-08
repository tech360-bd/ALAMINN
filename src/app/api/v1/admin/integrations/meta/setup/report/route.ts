import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { kitError } from "@/lib/kits/api";
import { getMetaVerificationReport } from "@/lib/integrations/meta-setup";
import { getOAuthConnectionState } from "@/lib/integrations/oauth-server";
import { OAUTH_PROVIDER_BY_ID } from "@/lib/integrations/oauth-catalog";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "integration_settings.view");
  if (guard.denied) { guard.response.headers.set("Cache-Control", "no-store"); return guard.response; }
  if (guard.session.role !== "OWNER" && guard.session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may download Meta verification evidence.", 403);
  try {
    const oauth = await getOAuthConnectionState(OAUTH_PROVIDER_BY_ID.meta);
    const report = await getMetaVerificationReport(oauth);
    const date = new Date().toISOString().slice(0, 10);
    return NextResponse.json(report, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="alaminn-meta-verification-${date}.json"`,
      },
    });
  } catch {
    return kitError("Could not generate the sanitized Meta verification report.", 500);
  }
}
