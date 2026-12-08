import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { decryptStoredAiSecret, encryptStoredAiSecret } from "@/lib/ai/free-providers";

const TOKEN_PREFIX = "integration_oauth:youtube:";
const API_ROOT = "https://www.googleapis.com/youtube/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 1_000_000;

export class YouTubeApiError extends Error {
  constructor(message: string, readonly status: number, readonly reason?: string) { super(message); }
}

async function readBoundedJson(response: Response): Promise<Record<string, unknown>> {
  const reader = response.body?.getReader();
  if (!reader) throw new YouTubeApiError("YouTube returned an empty response.", response.status);
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new YouTubeApiError("YouTube response exceeded the safe response limit.", response.status);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof YouTubeApiError) throw error;
    throw new YouTubeApiError("YouTube returned an invalid response.", response.status);
  } finally { reader.releaseLock(); }
}

async function loadTokenRows() {
  const keys = ["accessToken", "refreshToken", "expiresAt"].map((field) => `${TOKEN_PREFIX}${field}`);
  const rows = await db.setting.findMany({ where: { key: { in: keys } }, select: { key: true, value: true } });
  return new Map(rows.map((row) => [row.key.slice(TOKEN_PREFIX.length), row.value]));
}

/** Resolve an unexpired YouTube OAuth token and rotate it server-side when possible. */
export async function getYouTubeAccessToken() {
  const data = await loadTokenRows();
  const accessToken = decryptStoredAiSecret(data.get("accessToken"));
  const refreshToken = decryptStoredAiSecret(data.get("refreshToken"));
  const expiresAt = data.get("expiresAt") ? Date.parse(data.get("expiresAt")!) : 0;
  if (accessToken && (!expiresAt || expiresAt > Date.now() + 120_000)) return accessToken;
  if (!refreshToken) throw new YouTubeApiError("Connect or reauthorize the YouTube channel in Integration Hub.", 401, "reauthorization_required");
  const config = env();
  const clientId = config.integrationOAuthGoogleClientId;
  const clientSecret = config.integrationOAuthGoogleClientSecret;
  if (!clientId || !clientSecret) throw new YouTubeApiError("Google OAuth client credentials are not configured in the server secret manager.", 503, "client_not_configured");

  const body = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" });
  const response = await fetch(TOKEN_URL, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body,
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok || response.status >= 300) throw new YouTubeApiError("YouTube authorization expired or was revoked. Reconnect the channel.", response.status, "token_refresh_failed");
  const token = await readBoundedJson(response);
  if (typeof token.access_token !== "string" || token.access_token.length < 8 || token.access_token.length > 16_000) {
    throw new YouTubeApiError("Google did not return a usable YouTube access token.", 502, "invalid_token_response");
  }
  const nextExpiry = Number.isFinite(token.expires_in) && Number(token.expires_in) > 0
    ? new Date(Date.now() + Number(token.expires_in) * 1000).toISOString() : "";
  const writes = [
    db.setting.upsert({ where: { key: `${TOKEN_PREFIX}accessToken` }, update: { value: encryptStoredAiSecret(token.access_token) }, create: { key: `${TOKEN_PREFIX}accessToken`, value: encryptStoredAiSecret(token.access_token) } }),
    db.setting.upsert({ where: { key: `${TOKEN_PREFIX}expiresAt` }, update: { value: nextExpiry }, create: { key: `${TOKEN_PREFIX}expiresAt`, value: nextExpiry } }),
  ];
  await db.$transaction(writes);
  return token.access_token;
}

async function youtubeRequest(path: string, token: string, init: RequestInit = {}) {
  const url = new URL(`${API_ROOT}/${path.replace(/^\/+/, "")}`);
  const response = await fetch(url, {
    ...init,
    headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = await readBoundedJson(response);
  if (!response.ok || response.status >= 300) {
    const error = data.error && typeof data.error === "object" ? data.error as Record<string, unknown> : {};
    const errors = Array.isArray(error.errors) ? error.errors as Array<Record<string, unknown>> : [];
    const reason = typeof errors[0]?.reason === "string" ? errors[0].reason.slice(0, 80) : undefined;
    const message = response.status === 401 || response.status === 403
      ? "YouTube denied this operation. Check channel consent, API access and quota."
      : `YouTube API request failed (HTTP ${response.status}).`;
    throw new YouTubeApiError(message, response.status, reason);
  }
  return data;
}

function recordArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}
function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function safeText(value: unknown, max = 500) { return typeof value === "string" ? value.slice(0, max) : ""; }

export interface YouTubeChannel {
  id: string; title: string; description: string; customUrl: string | null; publishedAt: string | null;
  thumbnails: Record<string, unknown>; statistics: { viewCount: string | null; subscriberCount: string | null; videoCount: string | null };
  uploadsPlaylistId: string | null;
}

function mapChannel(item: Record<string, unknown>): YouTubeChannel {
  const snippet = record(item.snippet); const statistics = record(item.statistics);
  const content = record(item.contentDetails); const related = record(content.relatedPlaylists);
  return {
    id: safeText(item.id, 128), title: safeText(snippet.title, 200), description: safeText(snippet.description, 5000),
    customUrl: safeText(snippet.customUrl, 256) || null, publishedAt: safeText(snippet.publishedAt, 64) || null,
    thumbnails: record(snippet.thumbnails),
    statistics: { viewCount: safeText(statistics.viewCount, 32) || null, subscriberCount: safeText(statistics.subscriberCount, 32) || null, videoCount: safeText(statistics.videoCount, 32) || null },
    uploadsPlaylistId: safeText(related.uploads, 128) || null,
  };
}

export async function getYouTubeVideoMetadata(videoId: string, token?: string): Promise<YouTubeVideo | null> {
  if (!/^[A-Za-z0-9_-]{6,24}$/.test(videoId)) throw new YouTubeApiError("Invalid YouTube video ID.", 400, "invalid_video_id");
  const access = token ?? await getYouTubeAccessToken();
  const query = new URLSearchParams({ part: "snippet,contentDetails,status,statistics", id: videoId });
  const result = await youtubeRequest(`videos?${query}`, access);
  const item = recordArray(result.items)[0];
  return item ? mapVideo(item) : null;
}

export async function listYouTubeChannels(token?: string): Promise<YouTubeChannel[]> {
  const access = token ?? await getYouTubeAccessToken();
  // Build query explicitly so resource parts cannot be supplied by callers.
  const url = new URL(`${API_ROOT}/channels`);
  url.searchParams.set("part", "snippet,statistics,contentDetails");
  url.searchParams.set("mine", "true");
  const response = await fetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${access}` }, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const data = await readBoundedJson(response);
  if (!response.ok || response.status >= 300) throw new YouTubeApiError("Could not retrieve authorized YouTube channels.", response.status);
  return recordArray(data.items).map(mapChannel).filter((channel) => channel.id);
}

export interface YouTubeVideo {
  id: string; title: string; description: string; channelId: string; channelTitle: string;
  publishedAt: string | null; thumbnails: Record<string, unknown>; tags: string[]; categoryId: string | null;
  defaultLanguage: string | null; privacyStatus: string | null; uploadStatus: string | null; processingStatus: string | null;
  duration: string | null; viewCount: string | null; likeCount: string | null; commentCount: string | null;
}

function mapVideo(item: Record<string, unknown>): YouTubeVideo {
  const snippet = record(item.snippet); const status = record(item.status); const processing = record(item.processingDetails);
  const content = record(item.contentDetails); const statistics = record(item.statistics);
  return {
    id: safeText(item.id, 128), title: safeText(snippet.title, 200), description: safeText(snippet.description, 5000),
    channelId: safeText(snippet.channelId, 128), channelTitle: safeText(snippet.channelTitle, 200), publishedAt: safeText(snippet.publishedAt, 64) || null,
    thumbnails: record(snippet.thumbnails), tags: Array.isArray(snippet.tags) ? snippet.tags.filter((tag): tag is string => typeof tag === "string").slice(0, 500) : [],
    categoryId: safeText(snippet.categoryId, 12) || null, defaultLanguage: safeText(snippet.defaultLanguage, 32) || null,
    privacyStatus: safeText(status.privacyStatus, 32) || null, uploadStatus: safeText(status.uploadStatus, 32) || null,
    processingStatus: safeText(processing.processingStatus, 32) || null, duration: safeText(content.duration, 64) || null,
    viewCount: safeText(statistics.viewCount, 32) || null, likeCount: safeText(statistics.likeCount, 32) || null, commentCount: safeText(statistics.commentCount, 32) || null,
  };
}

export async function listYouTubeVideos(channelId: string, options?: { pageToken?: string; maxResults?: number }, token?: string) {
  const access = token ?? await getYouTubeAccessToken();
  const channels = await listYouTubeChannels(access);
  const channel = channels.find((item) => item.id === channelId);
  if (!channel) throw new YouTubeApiError("The selected channel is not available to the authorized Google account.", 403, "channel_not_authorized");
  const playlistId = channel.uploadsPlaylistId;
  if (!playlistId) return { videos: [] as YouTubeVideo[], nextPageToken: null as string | null };
  const pageSize = Math.min(50, Math.max(1, options?.maxResults ?? 25));
  const query = new URLSearchParams({ part: "snippet,contentDetails", playlistId, maxResults: String(pageSize) });
  if (options?.pageToken) query.set("pageToken", options.pageToken.slice(0, 500));
  const playlist = await youtubeRequest(`playlistItems?${query}`, access);
  const items = recordArray(playlist.items);
  const ids = items.map((item) => safeText(record(item.contentDetails).videoId, 128)).filter(Boolean);
  let videos: YouTubeVideo[] = [];
  if (ids.length) {
    const videoQuery = new URLSearchParams({ part: "snippet,contentDetails,status,statistics,processingDetails", id: ids.join(",") });
    const result = await youtubeRequest(`videos?${videoQuery}`, access);
    videos = recordArray(result.items).map(mapVideo);
  }
  return { videos, nextPageToken: safeText(playlist.nextPageToken, 500) || null };
}

export async function listYouTubePlaylists(channelId: string, token?: string) {
  const access = token ?? await getYouTubeAccessToken();
  const channels = await listYouTubeChannels(access);
  if (!channels.some((item) => item.id === channelId)) throw new YouTubeApiError("The selected channel is not available to the authorized Google account.", 403, "channel_not_authorized");
  const query = new URLSearchParams({ part: "snippet,status,contentDetails", mine: "true", maxResults: "50" });
  const result = await youtubeRequest(`playlists?${query}`, access);
  return recordArray(result.items).map((item) => {
    const snippet = record(item.snippet); const status = record(item.status); const details = record(item.contentDetails);
    return { id: safeText(item.id, 128), title: safeText(snippet.title, 200), description: safeText(snippet.description, 5000), privacyStatus: safeText(status.privacyStatus, 32), itemCount: typeof details.itemCount === "number" ? details.itemCount : 0 };
  });
}

export async function listYouTubeCategories(token?: string, regionCode = "BD") {
  const access = token ?? await getYouTubeAccessToken();
  const query = new URLSearchParams({ part: "snippet", regionCode: /^[A-Z]{2}$/.test(regionCode) ? regionCode : "BD" });
  const result = await youtubeRequest(`videoCategories?${query}`, access);
  return recordArray(result.items).filter((item) => record(item.snippet).assignable === true).map((item) => ({ id: safeText(item.id, 8), title: safeText(record(item.snippet).title, 120) })).filter((item) => item.id && item.title);
}

export async function updateYouTubeVideoMetadata(videoId: string, input: { channelId: string; title: string; description: string; tags: string[]; categoryId?: string; defaultLanguage?: string; privacyStatus: "private" | "unlisted" | "public" }, token?: string) {
  const access = token ?? await getYouTubeAccessToken();
  const cleanId = videoId.trim();
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(cleanId)) throw new YouTubeApiError("Invalid YouTube video ID.", 400, "invalid_video_id");
  const current = await youtubeRequest(`videos?${new URLSearchParams({ part: "snippet,status", id: cleanId })}`, access);
  const existing = recordArray(current.items)[0];
  if (!existing) throw new YouTubeApiError("Video not found on the authorized YouTube account.", 404, "video_not_found");
  const existingSnippet = record(existing.snippet);
  if (safeText(existingSnippet.channelId, 128) !== input.channelId) throw new YouTubeApiError("Video does not belong to the selected authorized channel.", 403, "channel_mismatch"); const existingStatus = record(existing.status);
  const title = input.title.trim(); const description = input.description;
  if (!title || title.length > 100) throw new YouTubeApiError("YouTube titles must contain 1–100 characters.", 400, "invalid_title");
  if (description.length > 5000) throw new YouTubeApiError("YouTube descriptions must be 5,000 characters or fewer.", 400, "invalid_description");
  const categoryId = input.categoryId || safeText(existingSnippet.categoryId, 12);
  if (categoryId && !/^\d{1,3}$/.test(categoryId)) throw new YouTubeApiError("The selected YouTube category is invalid.", 400, "invalid_category");
  const tags = [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 500);
  const body = {
    id: cleanId,
    snippet: {
      title, description, tags,
      categoryId: categoryId || undefined,
      defaultLanguage: input.defaultLanguage?.trim() || safeText(existingSnippet.defaultLanguage, 32) || undefined,
      defaultAudioLanguage: safeText(existingSnippet.defaultAudioLanguage, 32) || undefined,
    },
    status: { privacyStatus: input.privacyStatus, selfDeclaredMadeForKids: typeof existingStatus.selfDeclaredMadeForKids === "boolean" ? existingStatus.selfDeclaredMadeForKids : undefined },
  };
  const result = await youtubeRequest("videos?part=snippet,status", access, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return mapVideo(result);
}
