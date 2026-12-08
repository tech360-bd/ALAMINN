import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { kitError, kitOk } from "@/lib/kits/api";
import { checkAdminRateLimit, writeAudit } from "@/lib/admin-api-server";
import { sameOrigin } from "@/lib/kits/support";
import { readBoundedBytes } from "@/lib/http/bounded-body";
import { assertIntegrationAllowedToEnable, ServiceReviewGateError } from "@/lib/service-reviews/service";
import { queryYouTubeUploadStatus, transferYouTubeUploadChunk, YOUTUBE_UPLOAD_CHUNK_BYTES } from "@/lib/integrations/youtube-upload";
import { YouTubeApiError } from "@/lib/integrations/youtube-api";

export const dynamic = "force-dynamic";
const MAX_CHUNK = YOUTUBE_UPLOAD_CHUNK_BYTES;
interface Context { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, context: Context) {
  const guard = await requirePermission(req, "integration_settings.view");
  if (guard.denied) { guard.response.headers.set("Cache-Control", "no-store"); return guard.response; }
  if (guard.session.role !== "OWNER" && guard.session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may inspect YouTube upload state.", 403);
  const { id } = await context.params;
  try {
    await assertIntegrationAllowedToEnable("youtube-data-api");
    const status = await queryYouTubeUploadStatus(id, guard.session.userId);
    return kitOk(status, status.complete ? "YouTube confirms this upload is complete." : "YouTube upload checkpoint retrieved.");
  } catch (error) {
    if (error instanceof ServiceReviewGateError) return kitError("YouTube upload recovery is blocked by the Service Review governance gate.", 403);
    if (error instanceof YouTubeApiError) return kitError(error.message, error.status >= 500 ? 502 : error.status);
    return kitError("Could not query YouTube upload recovery state.", 502);
  }
}

export async function PUT(req: NextRequest, context: Context) {
  const guard = await requirePermission(req, "integration_settings.update");
  if (guard.denied) return guard.response;
  if (guard.session.role !== "OWNER" && guard.session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may transfer YouTube video bytes.", 403);
  if (!sameOrigin(req, true)) return kitError("Cross-origin request rejected.", 403);
  if (!checkAdminRateLimit(`youtube-upload-chunk:${guard.session.userId}`, 120).allowed) return kitError("Upload chunk rate limit reached. Retry shortly.", 429);
  const range = req.headers.get("content-range")?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
  if (!range) return kitError("A valid Content-Range header is required.", 400);
  const [, startText, endText, totalText] = range;
  const start = Number(startText); const end = Number(endText); const total = Number(totalText);
  if (![start, end, total].every(Number.isSafeInteger) || end - start + 1 > MAX_CHUNK || total > 512 * 1024 * 1024) return kitError("Upload chunk range or total size exceeds this server's supported limit.", 413);
  const body = await readBoundedBytes(req, MAX_CHUNK);
  if (!body.ok) return kitError("Invalid or oversized upload chunk.", body.status);
  const { id } = await context.params;
  try {
    await assertIntegrationAllowedToEnable("youtube-data-api");
    const result = await transferYouTubeUploadChunk(id, guard.session.userId, start, end, total, body.bytes);
    await writeAudit(guard.session, result.complete ? "youtube.video.upload.completed" : "youtube.video.upload.chunk", "YouTubeUpload", id, { bytes: body.bytes.byteLength, nextOffset: result.nextOffset, complete: result.complete });
    return kitOk(result, result.complete ? "YouTube returned a video ID and confirmed upload completion." : "Upload chunk acknowledged by YouTube.");
  } catch (error) {
    if (error instanceof ServiceReviewGateError) return kitError("YouTube uploads are blocked by the Service Review governance gate.", 403);
    if (error instanceof YouTubeApiError) return kitError(error.message, error.status >= 500 ? 502 : error.status);
    return kitError("Upload chunk could not be verified by YouTube.", 502);
  }
}
