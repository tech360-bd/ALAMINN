import type { NextRequest } from "next/server";
import { z } from "zod";
import { kitAction, kitError, kitOk } from "@/lib/kits/api";
import { writeAudit, checkAdminRateLimit } from "@/lib/admin-api-server";
import { assertIntegrationAllowedToEnable, ServiceReviewGateError } from "@/lib/service-reviews/service";
import { getYouTubeAccessToken, updateYouTubeVideoMetadata, YouTubeApiError } from "@/lib/integrations/youtube-api";

export const dynamic = "force-dynamic";
const schema = z.object({
  channelId: z.string().regex(/^[A-Za-z0-9_-]{6,128}$/),
  title: z.string().trim().min(1).max(100),
  description: z.string().max(5000),
  tags: z.array(z.string().trim().min(1).max(100)).max(100),
  categoryId: z.string().regex(/^\d{1,3}$/).optional(),
  defaultLanguage: z.string().max(32).optional(),
  privacyStatus: z.enum(["private", "unlisted", "public"]),
  ownerConfirmed: z.literal(true),
}).strict();

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return kitAction(req, "integration_settings.update", schema, async (input, session) => {
    if (session.role !== "OWNER" && session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may update YouTube metadata.", 403);
    if (!checkAdminRateLimit(`youtube-write:${session.userId}`, 12).allowed) return kitError("YouTube update limit reached. Try again later.", 429);
    try {
      await assertIntegrationAllowedToEnable("youtube-data-api");
      const token = await getYouTubeAccessToken();
      const updated = await updateYouTubeVideoMetadata(id, input, token);
      if (updated.channelId !== input.channelId) return kitError("The returned video does not belong to the selected channel; verify the channel and retry.", 409);
      await writeAudit(session, "youtube.video.metadata.update", "YouTubeVideo", id, {
        channelId: input.channelId,
        privacyStatus: input.privacyStatus,
        titleLength: input.title.length,
        descriptionLength: input.description.length,
        tagCount: input.tags.length,
      });
      return kitOk(updated, "YouTube confirmed the metadata update.");
    } catch (error) {
      if (error instanceof ServiceReviewGateError) return kitError("YouTube mutations are blocked by the Service Review governance gate.", 403);
      if (error instanceof YouTubeApiError) return kitError(error.message, error.status >= 500 ? 502 : error.status);
      return kitError("YouTube metadata update could not be verified. No success is claimed.", 502);
    }
  });
}
