import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { kitError, kitOk } from "@/lib/kits/api";
import { assertIntegrationAllowedToEnable, ServiceReviewGateError } from "@/lib/service-reviews/service";
import { getYouTubeAccessToken, listYouTubeCategories, YouTubeApiError } from "@/lib/integrations/youtube-api";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "integration_settings.view");
  if (guard.denied) { guard.response.headers.set("Cache-Control", "no-store"); return guard.response; }
  if (guard.session.role !== "OWNER" && guard.session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may view YouTube categories.", 403);
  try {
    await assertIntegrationAllowedToEnable("youtube-data-api");
    return kitOk(await listYouTubeCategories(await getYouTubeAccessToken()), "YouTube categories loaded.");
  } catch (error) {
    if (error instanceof ServiceReviewGateError) return kitError("YouTube API access is blocked by the Service Review governance gate.", 403);
    if (error instanceof YouTubeApiError) return kitError(error.message, error.status >= 500 ? 502 : error.status);
    return kitError("Could not load YouTube video categories.", 502);
  }
}
