import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/v1/voice/bangla-tts/route";

function postReq(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("https://app.example/api/v1/voice/bangla-tts", {
    method: "POST",
    headers: { "content-type": "application/json", host: "app.example", origin: "https://app.example", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  delete process.env.AZURE_SPEECH_KEY;
  delete process.env.AZURE_SPEECH_REGION;
});

describe("GET /api/v1/voice/bangla-tts", () => {
  it("reports unconfigured and lists voices, never the key", async () => {
    process.env.AZURE_SPEECH_KEY = "super-secret-azure-key-value";
    process.env.AZURE_SPEECH_REGION = "eastus";
    const res = await GET();
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toMatchObject({ configured: true });
    expect(text).toContain("bn-BD-NabanitaNeural");
    expect(text).not.toContain("super-secret-azure-key-value");
  });
});

describe("POST /api/v1/voice/bangla-tts", () => {
  it("returns 503 not_configured so the browser can fall back", async () => {
    const res = await POST(postReq({ text: "হ্যালো" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "not_configured" });
  });

  it("rejects an unsupported voice before any provider call", async () => {
    const res = await POST(postReq({ text: "হ্যালো", voice: "en-US-JennyNeural" }));
    expect(res.status).toBe(400);
  });

  it("rejects invalid JSON", async () => {
    const res = await POST(postReq("{not json"));
    expect(res.status).toBe(400);
  });

  it("refuses cross-origin requests", async () => {
    const res = await POST(postReq({ text: "হ্যালো" }, { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
  });
});
