import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { encryptStoredAiSecret, decryptStoredAiSecret } from "@/lib/ai/free-providers";
import { isEncryptedTokenPayload } from "@/lib/social/crypto";
import { getYouTubeAccessToken, listYouTubeChannels, YouTubeApiError } from "@/lib/integrations/youtube-api";

const API_ROOT = "https://www.googleapis.com/upload/youtube/v3/videos";
const SESSION_PREFIX = "integration_oauth:youtube:upload:";
const IDEMPOTENCY_PREFIX = "integration_oauth:youtube:upload-idempotency:";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const YOUTUBE_UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
export const YOUTUBE_UPLOAD_MAX_BYTES = 512 * 1024 * 1024;
const ALLOWED_VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime", "video/x-msvideo", "video/mpeg", "video/3gpp"]);

interface UploadSession {
  id: string; ownerId: string; channelId: string; size: number; contentType: string; expiresAt: string;
  uploadUrlCiphertext: string; title: string; description: string; privacyStatus: "private" | "unlisted" | "public";
}
export interface YouTubeUploadMetadata { channelId: string; title: string; description: string; tags: string[]; categoryId?: string; privacyStatus: "private" | "unlisted" | "public"; contentType: string; size: number }

async function safeError(response: Response) {
  try {
    const json: unknown = await response.json();
    if (json && typeof json === "object" && "error" in json) {
      const error = (json as { error?: { errors?: Array<{ reason?: unknown }> } }).error;
      const reason = error?.errors?.[0]?.reason;
      if (typeof reason === "string" && /^[A-Za-z0-9_]{1,80}$/.test(reason)) return reason;
    }
  } catch { /* provider error body is deliberately not exposed */ }
  return `HTTP ${response.status}`;
}

function validateUploadUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== "www.googleapis.com" || url.pathname !== "/upload/youtube/v3/videos" || url.username || url.password) {
    throw new YouTubeApiError("Google returned an invalid resumable-upload destination.", 502, "invalid_upload_location");
  }
  return url.toString();
}

async function storeSession(session: UploadSession) {
  await db.setting.upsert({ where: { key: `${SESSION_PREFIX}${session.id}` }, update: { value: JSON.stringify(session) }, create: { key: `${SESSION_PREFIX}${session.id}`, value: JSON.stringify(session) } });
}

async function readSession(id: string, ownerId: string): Promise<{ session: UploadSession; uploadUrl: string }> {
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new YouTubeApiError("Invalid upload session.", 404, "session_not_found");
  const row = await db.setting.findUnique({ where: { key: `${SESSION_PREFIX}${id}` }, select: { value: true } });
  if (!row?.value || row.value.length > 5000) throw new YouTubeApiError("Upload session was not found or has expired.", 404, "session_not_found");
  let session: UploadSession;
  try { session = JSON.parse(row.value) as UploadSession; } catch { throw new YouTubeApiError("Upload session metadata is invalid.", 500, "session_invalid"); }
  if (session.id !== id || session.ownerId !== ownerId) throw new YouTubeApiError("Upload session not found.", 404, "session_not_found");
  if (!Number.isFinite(Date.parse(session.expiresAt)) || Date.parse(session.expiresAt) <= Date.now()) {
    await db.setting.delete({ where: { key: `${SESSION_PREFIX}${id}` } }).catch(() => undefined);
    throw new YouTubeApiError("Upload session expired. Start the upload again.", 410, "session_expired");
  }
  if (!isEncryptedTokenPayload(session.uploadUrlCiphertext)) throw new YouTubeApiError("Upload session is invalid.", 500, "session_invalid");
  const uploadUrl = decryptStoredAiSecret(session.uploadUrlCiphertext);
  if (!uploadUrl) throw new YouTubeApiError("Upload session cannot be recovered with the current encryption key.", 500, "session_unreadable");
  return { session, uploadUrl: validateUploadUrl(uploadUrl) };
}

export async function beginYouTubeResumableUpload(input: YouTubeUploadMetadata, ownerId: string, idempotencyKey: string) {
  const clientKey = `${IDEMPOTENCY_PREFIX}${ownerId}:${idempotencyKey}`;
  const existing = await db.setting.findUnique({ where: { key: clientKey }, select: { value: true } });
  if (existing?.value) {
    try {
      const { session } = await readSession(existing.value, ownerId);
      return { sessionId: session.id, chunkSize: YOUTUBE_UPLOAD_CHUNK_BYTES, expiresAt: session.expiresAt, resumed: true };
    } catch { /* stale idempotency record: create a new session */ }
  }
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(input.channelId)) throw new YouTubeApiError("Select an authorized YouTube channel.", 400, "invalid_channel");
  if (!Number.isSafeInteger(input.size) || input.size < 1 || input.size > YOUTUBE_UPLOAD_MAX_BYTES) throw new YouTubeApiError("Video file must be between 1 byte and 512 MiB for this server upload workflow.", 413, "file_size_limit");
  if (!ALLOWED_VIDEO_TYPES.has(input.contentType)) throw new YouTubeApiError("Choose an MP4, WebM, QuickTime, AVI, MPEG or 3GPP video file.", 415, "unsupported_video_type");
  const title = input.title.trim();
  if (!title || title.length > 100 || input.description.length > 5000) throw new YouTubeApiError("Title must be 1–100 characters and description no more than 5,000 characters.", 400, "invalid_metadata");
  const token = await getYouTubeAccessToken();
  if (!(await listYouTubeChannels(token)).some((channel) => channel.id === input.channelId)) throw new YouTubeApiError("The selected channel is not authorized for this OAuth grant.", 403, "channel_not_authorized");
  const query = new URLSearchParams({ uploadType: "resumable", part: "snippet,status" });
  const body = {
    snippet: { title, description: input.description, tags: [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 100), categoryId: input.categoryId?.trim() || undefined },
    status: { privacyStatus: input.privacyStatus },
  };
  const response = await fetch(`${API_ROOT}?${query}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": input.contentType, "X-Upload-Content-Length": String(input.size) },
    body: JSON.stringify(body), redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok || response.status >= 300) throw new YouTubeApiError(`YouTube could not start the upload session (${await safeError(response)}).`, response.status, "upload_session_failed");
  const location = response.headers.get("location");
  if (!location) throw new YouTubeApiError("YouTube did not return a resumable upload session.", 502, "missing_upload_location");
  const uploadUrl = validateUploadUrl(location);
  const id = randomUUID();
  const session: UploadSession = {
    id, ownerId, channelId: input.channelId, size: input.size, contentType: input.contentType,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(), uploadUrlCiphertext: encryptStoredAiSecret(uploadUrl),
    title, description: input.description, privacyStatus: input.privacyStatus,
  };
  await storeSession(session);
  await db.setting.upsert({ where: { key: clientKey }, update: { value: id }, create: { key: clientKey, value: id } });
  return { sessionId: id, chunkSize: YOUTUBE_UPLOAD_CHUNK_BYTES, expiresAt: session.expiresAt, resumed: false };
}

async function completeOrOffset(response: Response) {
  if (response.status === 308) {
    const range = response.headers.get("range") || "";
    const end = range.match(/^bytes=0-(\d+)$/)?.[1];
    return { complete: false as const, nextOffset: end ? Number(end) + 1 : 0, video: null };
  }
  if (response.status === 200 || response.status === 201) {
    const data: unknown = await response.json().catch(() => null);
    if (!data || typeof data !== "object" || Array.isArray(data) || typeof (data as { id?: unknown }).id !== "string") {
      throw new YouTubeApiError("YouTube completed a transfer but returned no verifiable video ID.", 502, "invalid_upload_result");
    }
    const video = data as Record<string, unknown>;
    const snippet = video.snippet && typeof video.snippet === "object" ? video.snippet as Record<string, unknown> : {};
    const status = video.status && typeof video.status === "object" ? video.status as Record<string, unknown> : {};
    return { complete: true as const, nextOffset: null, video: { id: String(video.id), title: typeof snippet.title === "string" ? snippet.title : "", channelId: typeof snippet.channelId === "string" ? snippet.channelId : "", privacyStatus: typeof status.privacyStatus === "string" ? status.privacyStatus : "unknown", uploadStatus: typeof status.uploadStatus === "string" ? status.uploadStatus : "processing" } };
  }
  throw new YouTubeApiError(`YouTube upload transfer failed (HTTP ${response.status}).`, response.status, "upload_transfer_failed");
}

export async function transferYouTubeUploadChunk(id: string, ownerId: string, start: number, end: number, total: number, bytes: Uint8Array) {
  const { session, uploadUrl } = await readSession(id, ownerId);
  if (total !== session.size || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end >= total || bytes.byteLength !== end - start + 1 || bytes.byteLength > YOUTUBE_UPLOAD_CHUNK_BYTES) {
    throw new YouTubeApiError("Upload chunk range or size does not match this session.", 400, "invalid_chunk_range");
  }
  const response = await fetch(uploadUrl, {
    method: "PUT", headers: { "Content-Type": session.contentType, "Content-Length": String(bytes.byteLength), "Content-Range": `bytes ${start}-${end}/${total}` },
    body: Buffer.from(bytes), redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(180_000),
  });
  const result = await completeOrOffset(response);
  if (result.complete) await db.setting.delete({ where: { key: `${SESSION_PREFIX}${id}` } });
  return result;
}

export async function queryYouTubeUploadStatus(id: string, ownerId: string) {
  const { session, uploadUrl } = await readSession(id, ownerId);
  const response = await fetch(uploadUrl, {
    method: "PUT", headers: { "Content-Length": "0", "Content-Range": `bytes */${session.size}` },
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(30_000),
  });
  const result = await completeOrOffset(response);
  if (result.complete) await db.setting.delete({ where: { key: `${SESSION_PREFIX}${id}` } });
  return result;
}
