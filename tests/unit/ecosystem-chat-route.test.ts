import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ verify: vi.fn(), log: vi.fn(), router: vi.fn() }));
vi.mock("@/lib/ecosystem/gateway", () => ({ verifyEcosystemRequest: m.verify, logEcosystemUsage: m.log }));
vi.mock("@/lib/ai/free-router", () => ({ runFreeAiRouter: m.router }));

import { POST } from "@/app/api/v1/ecosystem/chat/completions/route";

const post = (body: object) =>
  POST(new NextRequest("https://a.example/api/v1/ecosystem/chat/completions", { method: "POST", body: JSON.stringify(body) }));
const body = { messages: [{ role: "user", content: "hi" }] };

describe("single key chat gateway", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    m.verify.mockResolvedValue({ allowed: true, credential: { id: "k1" } });
  });

  it("rejects a bad key before calling any provider", async () => {
    m.verify.mockResolvedValue({ allowed: false, response: NextResponse.json({}, { status: 401 }) });
    expect((await post(body))!.status).toBe(401);
    expect(m.router).not.toHaveBeenCalled();
  });

  it("answers without naming the provider", async () => {
    m.router.mockResolvedValue({ content: "hello", providerUsed: "groq", modelUsed: "x" });
    const text = await (await post(body))!.text();
    expect(text).toContain("hello");
    expect(text).not.toContain("groq");
  });
});
