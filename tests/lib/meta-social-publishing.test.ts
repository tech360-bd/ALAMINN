import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/social/crypto", () => ({ decryptToken: (value?: string | null) => value === "encrypted-page-token" ? "mock-page-token" : null }));

import { getAdapter } from "@/lib/social/adapters";

afterEach(() => vi.unstubAllGlobals());

describe("Meta publishing adapters with mocked Graph API", () => {
  const page = { externalId: "12345", tokenEncrypted: "encrypted-page-token" };
  const instagram = { externalId: "9988", tokenEncrypted: "encrypted-page-token" };

  it("confirms Facebook Page text publishing only when Meta returns a post ID", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id: "12345_abc" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const sent = await getAdapter("facebook").publish(page, "Approved test copy", []);
    expect(sent).toMatchObject({ status: "sent", providerId: "12345_abc", actuallySent: true });
    expect(fetchMock.mock.calls[0][0]).toBe("https://graph.facebook.com/v26.0/12345/feed");
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer mock-page-token" });
  });

  it("reports provider rejection without claiming Facebook delivery", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "permission denied" } }), { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await getAdapter("facebook").publish(page, "Approved test copy", []);
    expect(result).toMatchObject({ status: "failed", providerId: null, actuallySent: false });
  });

  it("uses the existing Instagram image container, readiness poll and publish workflow", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "container-1" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status_code: "FINISHED" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "media-1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await getAdapter("instagram").publish(instagram, "Approved caption", ["https://cdn.example.test/image.jpg"]);
    expect(result).toMatchObject({ status: "sent", providerId: "media-1", actuallySent: true });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://graph.facebook.com/v26.0/9988/media",
      "https://graph.facebook.com/v26.0/container-1?fields=status_code",
      "https://graph.facebook.com/v26.0/9988/media_publish",
    ]);
  });

  it("fails closed when Instagram media processing or publish is rejected", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "unsupported media" } }), { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await getAdapter("instagram").publish(instagram, "Approved caption", ["https://cdn.example.test/image.jpg"]);
    expect(result).toMatchObject({ status: "failed", providerId: null, actuallySent: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
