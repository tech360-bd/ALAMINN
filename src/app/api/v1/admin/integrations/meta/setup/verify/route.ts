import type { NextRequest } from "next/server";
import { z } from "zod";
import { kitAction, kitError, kitOk } from "@/lib/kits/api";
import { writeAudit } from "@/lib/admin-api-server";
import { verifyMetaDashboardSubscriptions } from "@/lib/integrations/meta-setup";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return kitAction(req, "integration_settings.update", z.object({}).strict(), async (_input, session) => {
    if (session.role !== "OWNER" && session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may check Meta app configuration.", 403);
    try {
      const result = await verifyMetaDashboardSubscriptions();
      await writeAudit(session, result.ok ? "integration.meta_dashboard_check_passed" : "integration.meta_dashboard_check_failed", "MetaSetup", "meta", { pageActive: result.page.active, callbackMatches: result.page.callbackMatches, pageFeedField: result.page.fields.includes("feed") });
      return kitOk(result, result.ok ? "Meta Page Webhooks configuration is active and matches the configured callback." : result.error ?? "Meta Dashboard configuration needs attention.");
    } catch (error) {
      const message = error instanceof Error && /Configure the Meta/.test(error.message) ? error.message : "Meta app configuration check could not complete. Check credentials and network availability.";
      await writeAudit(session, "integration.meta_dashboard_check_failed", "MetaSetup", "meta", { reason: message.includes("Configure the Meta") ? "credentials_missing" : "provider_check_failed" });
      return kitError(message, 502);
    }
  });
}
