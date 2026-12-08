import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { kitError, kitOk } from "@/lib/kits/api";
import { assertIntegrationAllowedToEnable, ServiceReviewGateError } from "@/lib/service-reviews/service";
import { checkAdminRateLimit } from "@/lib/admin-api-server";
import { getYouTubeAccessToken, listYouTubeVideos, YouTubeApiError } from "@/lib/integrations/youtube-api";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "integration_settings.view");
  if (guard.denied) { guard.response.headers.set("Cache-Control", "no-store"); return guard.response; }
  if (guard.session.role !== "OWNER" && guard.session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may view YouTube videos.", 403);
  if (!checkAdminRateLimit(`youtube-read:${guard.session.userId}`, 60).allowed) return kitError("YouTube read limit reached. Try again later.", 429);
  const url = new URL(req.url);
  const channelId = url.searchParams.get("channelId")?.trim() || "";
  const pageToken = url.searchParams.get("pageToken") || undefined;
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(channelId)) return kitError("Select an authorized YouTube channel.", 400);
  try {
    await assertIntegrationAllowedToEnable("youtube-data-api");
    const access = await getYouTubeAccessToken();
    const result = await listYouTubeVideos(channelId, { pageToken, maxResults: 25 }, access);
    return kitOk(result, "YouTube videos loaded.");
  } catch (error) {
    if (error instanceof ServiceReviewGateError) return kitError("YouTube API access is blocked by the Service Review governance gate.", 403);
    if (error instanceof YouTubeApiError) return kitError(error.message, error.status >= 500 ? 502 : error.status);
    return kitError("Could not load YouTube videos. Check channel authorization and API quota.", 502);
  }
}
