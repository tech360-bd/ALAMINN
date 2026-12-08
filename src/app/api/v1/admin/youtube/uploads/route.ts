import type { NextRequest } from "next/server";
import { z } from "zod";
import { kitAction, kitError, kitOk } from "@/lib/kits/api";
import { checkAdminRateLimit, writeAudit } from "@/lib/admin-api-server";
import { assertIntegrationAllowedToEnable, ServiceReviewGateError } from "@/lib/service-reviews/service";
import { beginYouTubeResumableUpload, YouTubeUploadMetadata } from "@/lib/integrations/youtube-upload";
import { YouTubeApiError } from "@/lib/integrations/youtube-api";

export const dynamic = "force-dynamic";
const schema = z.object({
  channelId: z.string().regex(/^[A-Za-z0-9_-]{6,128}$/),
  title: z.string().trim().min(1).max(100),
  description: z.string().max(5000).default(""),
  tags: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
  categoryId: z.string().regex(/^\d{1,3}$/).optional(),
  privacyStatus: z.enum(["private", "unlisted", "public"]).default("private"),
  contentType: z.string().max(100),
  size: z.number().int().positive().max(512 * 1024 * 1024),
  idempotencyKey: z.string().uuid(),
  ownerConfirmed: z.literal(true),
}).strict();

export async function POST(req: NextRequest) {
  return kitAction(req, "integration_settings.update", schema, async (input, session) => {
    if (session.role !== "OWNER" && session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may upload to YouTube.", 403);
    if (!checkAdminRateLimit(`youtube-upload:${session.userId}`, 5).allowed) return kitError("Upload session limit reached. Try again later.", 429);
    try {
      await assertIntegrationAllowedToEnable("youtube-data-api");
      const { ownerConfirmed: _confirmed, idempotencyKey, ...metadata } = input;
      const result = await beginYouTubeResumableUpload(metadata as YouTubeUploadMetadata, session.userId, idempotencyKey);
      await writeAudit(session, "youtube.video.upload_session.create", "YouTubeUpload", result.sessionId, { size: input.size, contentType: input.contentType, channelId: input.channelId, resumed: result.resumed });
      return kitOk(result, result.resumed ? "Recovered the existing resumable upload session." : "YouTube resumable upload session started.", 201);
    } catch (error) {
      if (error instanceof ServiceReviewGateError) return kitError("YouTube uploads are blocked by the Service Review governance gate.", 403);
      if (error instanceof YouTubeApiError) return kitError(error.message, error.status >= 500 ? 502 : error.status);
      return kitError("YouTube upload session could not be started.", 502);
    }
  });
}
