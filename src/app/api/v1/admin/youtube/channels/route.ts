import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { kitError, kitOk } from "@/lib/kits/api";
import { getOAuthConnectionState } from "@/lib/integrations/oauth-server";
import { OAUTH_PROVIDER_BY_ID } from "@/lib/integrations/oauth-catalog";
import { assertIntegrationAllowedToEnable, ServiceReviewGateError } from "@/lib/service-reviews/service";
import { getYouTubeAccessToken, listYouTubeChannels, YouTubeApiError } from "@/lib/integrations/youtube-api";
import { checkAdminRateLimit, writeAudit } from "@/lib/admin-api-server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "integration_settings.view");
  if (guard.denied) { guard.response.headers.set("Cache-Control", "no-store"); return guard.response; }
  if (guard.session.role !== "OWNER" && guard.session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may view authorized YouTube channel details.", 403);
  if (!checkAdminRateLimit(`youtube-read:${guard.session.userId}`, 60).allowed) return kitError("YouTube read limit reached. Try again later.", 429);
  const connection = await getOAuthConnectionState(OAUTH_PROVIDER_BY_ID.youtube);
  if (!connection.connected && !connection.reauthorizeRequired) return kitOk({ connected: false, reauthorizeRequired: false, accountName: null, expiresAt: null, grantedScopes: [], channels: [], governanceRequired: "youtube-data-api" }, "Connect a YouTube channel through Integration Hub.");
  try {
    await assertIntegrationAllowedToEnable("youtube-data-api");
    const token = await getYouTubeAccessToken();
    const channels = await listYouTubeChannels(token);
    await writeAudit(guard.session, "youtube.channels.read", "YouTubeChannel", "authorized", { channelCount: channels.length });
    return kitOk({ connected: true, reauthorizeRequired: false, accountName: connection.accountName, expiresAt: connection.expiresAt, grantedScopes: connection.grantedScopes, channels, governanceRequired: null }, "Authorized YouTube channels loaded.");
  } catch (error) {
    if (error instanceof ServiceReviewGateError) return kitError("YouTube API access is blocked by the Service Review governance gate. Review youtube-data-api before channel access.", 403);
    if (error instanceof YouTubeApiError) return kitError(error.message, error.status >= 500 ? 502 : error.status);
    return kitError("Could not retrieve authorized YouTube channels. Check OAuth readiness and the YouTube Data API.", 502);
  }
}
