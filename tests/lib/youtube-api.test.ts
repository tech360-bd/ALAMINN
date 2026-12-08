import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: new Map<string, string>(),
  upsert: vi.fn(async ({ where, create, update }: { where: { key: string }; create: { key: string; value: string }; update: { value: string } }) => {
    mocks.rows.set(where.key, mocks.rows.has(where.key) ? update.value : create.value); return {};
  }),
  transaction: vi.fn(async (operations: Promise<unknown>[]) => Promise.all(operations)),
  env: { integrationOAuthGoogleClientId: "client-id", integrationOAuthGoogleClientSecret: "client-secret" },
}));
vi.mock("@/lib/db", () => ({ db: {
  setting: { findMany: vi.fn(async ({ where }: { where: { key: { in: string[] } } }) => where.key.in.filter((key) => mocks.rows.has(key)).map((key) => ({ key, value: mocks.rows.get(key)! }))), upsert: mocks.upsert },
  $transaction: mocks.transaction,
} }));
vi.mock("@/lib/env", () => ({ env: () => mocks.env }));
vi.mock("@/lib/ai/free-providers", () => ({
  decryptStoredAiSecret: (value?: string | null) => value?.startsWith("encrypted:") ? value.slice(10) : "",
  encryptStoredAiSecret: (value: string) => `encrypted-length:${value.length}`,
}));

import { getYouTubeAccessToken, listYouTubeChannels, listYouTubeVideos, updateYouTubeVideoMetadata } from "@/lib/integrations/youtube-api";
function json(data: unknown, status = 200, headers: Record<string, string> = {}) { return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } }); }

const channel = { id: "UCchannel123", snippet: { title: "Test Channel", description: "A test channel", thumbnails: { default: { url: "https://i.ytimg.com/test.jpg" } } }, statistics: { viewCount: "1000", subscriberCount: "42", videoCount: "2" }, contentDetails: { relatedPlaylists: { uploads: "UUuploads123" } } };

describe("YouTube Data API client (mock provider responses)", () => {
  beforeEach(() => { mocks.rows.clear(); vi.clearAllMocks(); vi.stubGlobal("fetch", vi.fn()); });

  it("uses a valid encrypted token without making a provider refresh request", async () => {
    mocks.rows.set("integration_oauth:youtube:accessToken", "encrypted:youtube-token");
    mocks.rows.set("integration_oauth:youtube:expiresAt", new Date(Date.now() + 600_000).toISOString());
    await expect(getYouTubeAccessToken()).resolves.toBe("youtube-token");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refreshes an expired token server-side and persists only encrypted access material", async () => {
    mocks.rows.set("integration_oauth:youtube:accessToken", "encrypted:old-token");
    mocks.rows.set("integration_oauth:youtube:refreshToken", "encrypted:refresh-secret");
    mocks.rows.set("integration_oauth:youtube:expiresAt", new Date(Date.now() - 1000).toISOString());
    vi.mocked(fetch).mockResolvedValueOnce(json({ access_token: "new-access-token", expires_in: 3600 }));
    await expect(getYouTubeAccessToken()).resolves.toBe("new-access-token");
    expect(String(mocks.rows.get("integration_oauth:youtube:accessToken"))).toBe("encrypted-length:16");
    expect(String(mocks.rows.get("integration_oauth:youtube:accessToken"))).not.toContain("new-access-token");
    expect((vi.mocked(fetch).mock.calls[0][1] as RequestInit).redirect).toBe("manual");
  });

  it("retrieves real channel fields from the fixed YouTube API origin", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [channel] }));
    const result = await listYouTubeChannels("valid-access-token");
    expect(result[0]).toMatchObject({ id: "UCchannel123", title: "Test Channel", statistics: { subscriberCount: "42" }, uploadsPlaylistId: "UUuploads123" });
    const requestUrl = new URL(String(vi.mocked(fetch).mock.calls[0][0]));
    expect(requestUrl.origin).toBe("https://www.googleapis.com");
    expect(requestUrl.searchParams.get("mine")).toBe("true");
    expect(requestUrl.searchParams.get("part")).toContain("statistics");
    expect((vi.mocked(fetch).mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer valid-access-token" });
  });

  it("retrieves uploaded video status and statistics through the channel uploads playlist", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(json({ items: [channel] }))
      .mockResolvedValueOnce(json({ items: [{ contentDetails: { videoId: "video-id-123" } }] }))
      .mockResolvedValueOnce(json({ items: [{ id: "video-id-123", snippet: { title: "Published clip", description: "Body", channelId: "UCchannel123", channelTitle: "Test Channel", tags: ["one"], categoryId: "22" }, status: { privacyStatus: "unlisted", uploadStatus: "processed" }, processingDetails: { processingStatus: "succeeded" }, contentDetails: { duration: "PT1M2S" }, statistics: { viewCount: "17" } }] }));
    const result = await listYouTubeVideos("UCchannel123", { maxResults: 5 }, "valid-access-token");
    expect(result.videos[0]).toMatchObject({ id: "video-id-123", title: "Published clip", privacyStatus: "unlisted", processingStatus: "succeeded", viewCount: "17" });
    expect(result.nextPageToken).toBeNull();
    expect(String(vi.mocked(fetch).mock.calls[1][0])).toContain("playlistItems?");
    expect(String(vi.mocked(fetch).mock.calls[2][0])).toContain("videos?");
  });

  it("verifies channel ownership and retrieves the provider response after metadata update", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(json({ items: [{ id: "video-id-123", snippet: { channelId: "UCchannel123", title: "Old title", categoryId: "22" }, status: { privacyStatus: "private" } }] }))
      .mockResolvedValueOnce(json({ id: "video-id-123", snippet: { channelId: "UCchannel123", title: "New title", description: "Approved", tags: ["new"], categoryId: "22" }, status: { privacyStatus: "unlisted", uploadStatus: "processed" } }));
    const result = await updateYouTubeVideoMetadata("video-id-123", { channelId: "UCchannel123", title: "New title", description: "Approved", tags: ["new"], privacyStatus: "unlisted" }, "valid-access-token");
    expect(result).toMatchObject({ id: "video-id-123", title: "New title", privacyStatus: "unlisted" });
    const request = vi.mocked(fetch).mock.calls[1][1] as RequestInit;
    expect(request.method).toBe("PUT");
    expect(JSON.parse(String(request.body))).toMatchObject({ id: "video-id-123", snippet: { title: "New title", categoryId: "22" }, status: { privacyStatus: "unlisted" } });
  });

  it("does not mutate a video belonging to another channel", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [{ id: "video-id-123", snippet: { channelId: "different-channel" }, status: {} }] }));
    await expect(updateYouTubeVideoMetadata("video-id-123", { channelId: "UCchannel123", title: "New title", description: "", tags: [], privacyStatus: "private" }, "valid-access-token")).rejects.toThrow(/does not belong/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
