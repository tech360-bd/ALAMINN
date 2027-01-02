import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  verify: vi.fn(),
  logUsage: vi.fn(async () => undefined),
  route: vi.fn(),
  stream: vi.fn(),
  resolveProviders: vi.fn(),
  stop: vi.fn(),
}));

vi.mock("@/lib/ecosystem/gateway", () => ({
  verifyEcosystemRequest: mocks.verify,
  logEcosystemUsage: mocks.logUsage,
}));
vi.mock("@/lib/ai/free-router", () => ({ runFreeAiRouter: mocks.route }));
vi.mock("@/lib/personal-intelligence/crypto-envelope", () => ({
  isEmergencyStopActive: mocks.stop,
}));
vi.mock("@/lib/ai/free-router-stream", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/free-router-stream")>();
  return { ...actual, streamFreeAiRouter: mocks.stream };
});
vi.mock("@/lib/ai/free-providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/free-providers")>();
  return { ...actual, resolveAllProviderConfigs: mocks.resolveProviders };
});

import { POST as completionsRoute } from "@/app/api/v1/gateway/v1/chat/completions/route";
import { GET as modelsRoute } from "@/app/api/v1/gateway/v1/models/route";

// Route handlers are typed as possibly returning undefined; the gateway always returns a Response.
const completions = (req: NextRequest) => completionsRoute(req) as Promise<Response>;
const models = (req: NextRequest) => modelsRoute(req) as Promise<Response>;

const KEY = { id: "key_1", name: "t", scopes: ["chat:invoke"], hmacSecret: "k", rateLimitPerMin: 60 };
const allowed = { allowed: true, credential: KEY, rateRemaining: 59 };

function chatRequest(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("https://alaminn.test/api/v1/gateway/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer ak_live_test", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  mocks.verify.mockReset();
  mocks.route.mockReset();
  mocks.stream.mockReset();
  mocks.logUsage.mockClear();
  mocks.resolveProviders.mockReset();
  mocks.stop.mockReset().mockResolvedValue({ halted: false, reason: null, updatedAt: null });
});

describe("POST /api/v1/gateway/v1/chat/completions", () => {
  it("returns the guard's response unchanged when authentication fails", async () => {
    const { NextResponse } = await import("next/server");
    mocks.verify.mockResolvedValueOnce({ allowed: false, response: NextResponse.json({ error: "nope" }, { status: 401 }) });
    const res = await completions(chatRequest({ messages: [{ role: "user", content: "hi" }] }));
    expect(res.status).toBe(401);
    expect(mocks.route).not.toHaveBeenCalled();
  });

  it("requires the chat:invoke scope on the verifier", async () => {
    mocks.verify.mockResolvedValueOnce({ allowed: false, response: new Response("x", { status: 403 }) });
    await completions(chatRequest({ messages: [{ role: "user", content: "hi" }] }));
    expect(mocks.verify.mock.calls[0][2]).toMatchObject({ scope: "chat:invoke" });
  });

  it("fails closed before inference when Emergency Stop is active", async () => {
    mocks.verify.mockResolvedValueOnce(allowed);
    mocks.stop.mockResolvedValueOnce({ halted: true, reason: "operator drill", updatedAt: null });
    const res = await completions(chatRequest({ messages: [{ role: "user", content: "hi" }] }));
    expect(res.status).toBe(423);
    expect(mocks.route).not.toHaveBeenCalled();
    expect(mocks.stream).not.toHaveBeenCalled();
  });

  it("serves an OpenAI chat.completion through the platform router with per-key cache isolation", async () => {
    mocks.verify.mockResolvedValueOnce(allowed);
    mocks.route.mockResolvedValueOnce({
      content: "Bangla-English ok", providerUsed: "cerebras", providerName: "Cerebras", modelUsed: "llama3.1-8b",
      tierUsed: "fast", cached: false, latencyMs: 5, fallbackTrail: [], toolTraces: [], generatedImages: [], reasoning: undefined,
    });
    const res = await completions(chatRequest({ model: "cerebras/llama3.1-8b", messages: [{ role: "system", content: "s" }, { role: "user", content: "hi" }], max_tokens: 50 }));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toMatch(/^req_/);
    const body = await res.json();
    expect(body.object).toBe("chat.completion");
    expect(body.choices[0].message.content).toBe("Bangla-English ok");
    expect(body.x_alamin.provider).toBe("cerebras");
    const call = mocks.route.mock.calls[0][0];
    expect(call.preferredProvider).toBe("cerebras");
    expect(call.preferredModel).toBe("llama3.1-8b");
    expect(call.systemPrompt).toBe("s");
    expect(call.maxTokens).toBe(50);
    expect(call.cacheScope.userId).toBe("apikey:key_1");
    expect(mocks.logUsage).toHaveBeenCalledWith(KEY, "/api/v1/gateway/v1/chat/completions", "POST", 200, expect.any(Number));
  });

  it("uses automatic routing for the default model", async () => {
    mocks.verify.mockResolvedValueOnce(allowed);
    mocks.route.mockResolvedValueOnce({ content: "ok", providerUsed: "groq", providerName: "Groq", modelUsed: "m", tierUsed: "fast", cached: false, latencyMs: 1, fallbackTrail: [], toolTraces: [], generatedImages: [] });
    await completions(chatRequest({ messages: [{ role: "user", content: "hi" }] }));
    expect(mocks.route.mock.calls[0][0].preferredProvider).toBe("auto");
  });

  it("forwards each upstream token as its own SSE frame, then usage and [DONE]", async () => {
    mocks.verify.mockResolvedValueOnce(allowed);
    mocks.stream.mockImplementationOnce(async function* () {
      yield { type: "delta", content: "Hel" };
      yield { type: "delta", content: "lo" };
      yield {
        type: "done",
        providerUsed: "cerebras",
        providerName: "Cerebras",
        modelUsed: "llama3.1-8b",
        usage: { promptTokens: 4, completionTokens: 2, totalTokens: 6 },
        fallbackTrail: [],
      };
    });
    const res = await completions(chatRequest({ stream: true, messages: [{ role: "user", content: "hi" }] }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const frames = (await res.text()).split("\n\n").filter(Boolean);
    expect(frames[frames.length - 1]).toBe("data: [DONE]");
    const chunks = frames.slice(0, -1).map((f) => JSON.parse(f.replace(/^data: /, "")));
    expect(chunks[0].choices[0].delta.content).toBe("Hel");
    expect(chunks[1].choices[0].delta.content).toBe("lo");
    const last = chunks[chunks.length - 1];
    expect(last.choices[0].finish_reason).toBe("stop");
    expect(last.usage).toEqual({ prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 });
    expect(last.x_alamin).toEqual({ provider: "cerebras", model: "llama3.1-8b" });
    expect(mocks.logUsage).toHaveBeenCalledWith(KEY, "/api/v1/gateway/v1/chat/completions", "POST", 200, expect.any(Number));
  });

  it("returns a normal JSON 503 when no provider can start, without opening a stream", async () => {
    mocks.verify.mockResolvedValueOnce(allowed);
    const { StreamSetupError } = await import("@/lib/ai/free-router-stream");
    mocks.stream.mockImplementationOnce(async function* () {
      throw new StreamSetupError("HTTP 500: internal detail sk-should-not-leak-0123456789", []);
    });
    const res = await completions(chatRequest({ stream: true, messages: [{ role: "user", content: "hi" }] }));
    expect(res.status).toBe(503);
    expect(res.headers.get("content-type")).toContain("application/json");
    const text = await res.text();
    expect(text).toContain("upstream_unavailable");
    expect(text).not.toContain("sk-should-not-leak");
  });

  it("sends an in-band error frame when the upstream fails after output started", async () => {
    mocks.verify.mockResolvedValueOnce(allowed);
    mocks.stream.mockImplementationOnce(async function* () {
      yield { type: "delta", content: "partial" };
      throw new Error("socket reset with sk-leak-check-0123456789abcdef");
    });
    const res = await completions(chatRequest({ stream: true, messages: [{ role: "user", content: "hi" }] }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('"content":"partial"');
    expect(text).toContain("failed mid-response");
    expect(text).not.toContain("sk-leak-check");
    expect(text.trim().endsWith("data: [DONE]")).toBe(true);
  });

  it("refuses to present the local grounded fallback as a model completion", async () => {
    mocks.verify.mockResolvedValueOnce(allowed);
    mocks.route.mockResolvedValueOnce({ content: "grounded", providerUsed: "local-grounded", providerName: "Local", modelUsed: "x", tierUsed: "fast", cached: false, latencyMs: 1, fallbackTrail: [], toolTraces: [], generatedImages: [] });
    const res = await completions(chatRequest({ messages: [{ role: "user", content: "hi" }] }));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("upstream_unavailable");
  });

  it("returns 400 for invalid JSON and unsupported tool calling without calling the router", async () => {
    mocks.verify.mockResolvedValue(allowed);
    const badJson = await completions(chatRequest("{not json"));
    expect(badJson.status).toBe(400);
    const tools = await completions(chatRequest({ tools: [], messages: [{ role: "user", content: "hi" }] }));
    expect(tools.status).toBe(400);
    expect((await tools.json()).error.code).toBe("unsupported_feature");
    expect(mocks.route).not.toHaveBeenCalled();
  });

  it("maps upstream failures to 502 without leaking provider internals", async () => {
    mocks.verify.mockResolvedValueOnce(allowed);
    mocks.route.mockRejectedValueOnce(new Error("secret upstream detail sk-123"));
    const res = await completions(chatRequest({ messages: [{ role: "user", content: "hi" }] }));
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain("sk-123");
  });
});

describe("GET /api/v1/gateway/v1/models", () => {
  it("lists only configured providers' models", async () => {
    mocks.verify.mockResolvedValueOnce(allowed);
    mocks.resolveProviders.mockResolvedValueOnce({
      providers: [
        { spec: { id: "cerebras" }, enabled: true, configured: true },
        { spec: { id: "groq" }, enabled: true, configured: false },
      ],
      global: {},
    });
    const res = await models(new NextRequest("https://alaminn.test/api/v1/gateway/v1/models", { headers: { authorization: "Bearer ak_live_test" } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    const ids: string[] = body.data.map((m: { id: string }) => m.id);
    expect(ids).toContain("alamin-ai");
    expect(ids.some((id) => id.startsWith("cerebras/"))).toBe(true);
    expect(ids.some((id) => id.startsWith("groq/"))).toBe(false);
  });

  it("rejects unauthenticated discovery", async () => {
    const { NextResponse } = await import("next/server");
    mocks.verify.mockResolvedValueOnce({ allowed: false, response: NextResponse.json({}, { status: 401 }) });
    const res = await models(new NextRequest("https://alaminn.test/api/v1/gateway/v1/models"));
    expect(res.status).toBe(401);
  });
});
