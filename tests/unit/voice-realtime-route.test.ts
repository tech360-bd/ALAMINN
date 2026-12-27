import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ permission: vi.fn(), setting: vi.fn(), count: vi.fn(), agent: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requirePermission: m.permission }));
vi.mock("@/lib/db", () => ({ db: { setting: { findUnique: m.setting }, auditLog: { count: m.count } } }));
vi.mock("@/lib/agent/runtime", () => ({ runCanonicalAgentTurn: m.agent }));
vi.mock("@/lib/admin-api-server", () => ({
  checkAdminRateLimit: () => ({ allowed: true }),
  writeAudit: m.audit,
  ok: (data: unknown) => Response.json({ success: true, data }),
  fail: (message: string, _errors: string[], status: number) => Response.json({ message }, { status }),
}));

import { POST } from "@/app/api/v1/admin/voice-realtime/route";

const post = (body: object) =>
  POST(new NextRequest("https://a.example/api/v1/admin/voice-realtime", { method: "POST", body: JSON.stringify(body) }));
const session = { action: "session", sdp: "v=0 offer-sdp-text" };

describe("realtime voice route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.unstubAllGlobals();
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    m.permission.mockResolvedValue({ denied: false, session: { userId: "u1", role: "ADMIN" } });
    m.setting.mockResolvedValue({ value: "true" });
    m.count.mockResolvedValue(0);
  });

  it("refuses when switched off or over quota, without calling OpenAI", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    m.setting.mockResolvedValueOnce(null);
    expect((await post(session)).status).toBe(403);
    m.count.mockResolvedValue(999);
    expect((await post(session)).status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns only the SDP answer and never the key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("v=0 answer")));
    const res = await post(session);
    expect(await res.text()).toBe("v=0 answer");
    expect(m.audit).toHaveBeenCalledOnce();
  });

  it("runs questions through the agent with the caller's own role", async () => {
    m.agent.mockResolvedValue({ content: "answer" });
    expect((await post({ action: "ask", question: "status?" })).status).toBe(200);
    expect(m.agent.mock.calls[0][0]).toMatchObject({ userId: "u1", role: "ADMIN" });
  });
});
