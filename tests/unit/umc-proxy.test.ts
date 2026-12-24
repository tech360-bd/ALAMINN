import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/session", () => ({ getSessionUser: vi.fn(async () => null) }));

import { validateUpstreamUrl } from "@/app/api/umc/[...path]/route";
import { getSessionUser } from "@/lib/auth/session";

describe("UMC upstream proxy guard", () => {
  beforeEach(() => {
    vi.stubEnv("UMC_SERVICE_URL", "http://127.0.0.1:3010");
    vi.stubEnv("UMC_ALLOW_REMOTE_UPSTREAM", undefined);
    vi.stubEnv("NODE_ENV", "production");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("accepts loopback HTTP by default", () => {
    expect(validateUpstreamUrl("http://127.0.0.1:3010")).toBe("http://127.0.0.1:3010");
    expect(validateUpstreamUrl("https://[::1]:3010")).toBe("https://[::1]:3010");
  });

  it("rejects remote, plaintext-remote, credentialed and malformed upstreams", () => {
    expect(() => validateUpstreamUrl("https://umc.example.com")).toThrow(/UMC_ALLOW_REMOTE_UPSTREAM/);
    vi.stubEnv("UMC_ALLOW_REMOTE_UPSTREAM", "1");
    expect(validateUpstreamUrl("https://umc.example.com")).toBe("https://umc.example.com");
    expect(() => validateUpstreamUrl("http://umc.example.com")).toThrow(/HTTPS/);
    expect(() => validateUpstreamUrl("https://user:pass@umc.example.com")).toThrow(/credentials/);
    expect(() => validateUpstreamUrl("not-a-url")).toThrow(/Invalid/);
  });

  it("returns 401 when no session is present", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    const { GET } = await import("@/app/api/umc/[...path]/route");
    const { NextRequest } = await import("next/server");
    const res = await GET(
      new NextRequest("http://127.0.0.1:3056/api/umc/status"),
      { params: Promise.resolve({ path: ["status"] }) },
    );
    expect(res.status).toBe(401);
  });

  it("rejects path traversal segments before contacting any upstream", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      sessionId: "s1", accountId: "a1", email: "s@example.test", name: "S", role: "ADMIN",
    });
    const { GET } = await import("@/app/api/umc/[...path]/route");
    const { NextRequest } = await import("next/server");
    const res = await GET(
      new NextRequest("http://127.0.0.1:3056/api/umc/..%2Fetc", {
        headers: { cookie: "alo_session=test-token" },
      }),
      { params: Promise.resolve({ path: ["..", "etc"] }) },
    );
    expect(res.status).toBe(400);
  });

  it("fails closed with a generic error when the upstream URL is unauthorized", async () => {
    vi.stubEnv("UMC_SERVICE_URL", "https://evil.example");
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      sessionId: "s1", accountId: "a1", email: "s@example.test", name: "S", role: "ADMIN",
    });
    const { GET } = await import("@/app/api/umc/[...path]/route");
    const { NextRequest } = await import("next/server");
    const res = await GET(
      new NextRequest("http://127.0.0.1:3056/api/umc/status", {
        headers: { cookie: "alo_session=test-token" },
      }),
      { params: Promise.resolve({ path: ["status"] }) },
    );
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body).toEqual({ error: "Messaging service unreachable" });
    expect(JSON.stringify(body)).not.toContain("evil.example");
  });
});
