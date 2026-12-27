import { describe, it, expect } from "vitest";
import {
  normalizeChatCompletionRequest,
  resolveGatewayModel,
  buildChatCompletion,
  buildChatCompletionSse,
  buildModelList,
  gatewayErrorBody,
  GATEWAY_MAX_CONTENT_CHARS,
} from "@/lib/api-platform/openai-gateway";

const base = { messages: [{ role: "user", content: "hello" }] };

describe("OpenAI-compatible gateway: request normalization", () => {
  it("defaults to automatic routing and maps system/developer messages to the system prompt", () => {
    const r = normalizeChatCompletionRequest({
      messages: [
        { role: "system", content: "be brief" },
        { role: "developer", content: "use English" },
        { role: "user", content: [{ type: "text", text: "hi" }, { type: "text", text: "there" }] },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.routing).toEqual({ mode: "auto" });
    expect(r.value.requestedModel).toBe("alamin-ai");
    expect(r.value.systemPrompt).toBe("be brief\n\nuse English");
    expect(r.value.messages).toEqual([{ role: "user", content: "hi\nthere" }]);
    expect(r.value.stream).toBe(false);
  });

  it("rejects tool calling, response_format and n>1 explicitly instead of silently dropping them", () => {
    for (const extra of [{ tools: [{ type: "function" }] }, { tool_choice: "auto" }, { functions: [] }, { response_format: { type: "json_object" } }, { n: 2 }]) {
      const r = normalizeChatCompletionRequest({ ...base, ...extra });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("unsupported_feature");
    }
  });

  it("rejects non-text content parts such as images", () => {
    const r = normalizeChatCompletionRequest({
      messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "https://x.test/a.png" } }] }],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("unsupported_content");
  });

  it("requires the final non-system message to be from the user", () => {
    const r = normalizeChatCompletionRequest({ messages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }] });
    expect(r.ok).toBe(false);
  });

  it("enforces the conversation size limit", () => {
    const big = "x".repeat(GATEWAY_MAX_CONTENT_CHARS);
    const r = normalizeChatCompletionRequest({
      messages: [{ role: "user", content: big }, { role: "user", content: big }, { role: "user", content: "y" }],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.status).toBe(413);
  });

  it("rejects malformed bodies and out-of-range parameters", () => {
    expect(normalizeChatCompletionRequest({ messages: [] }).ok).toBe(false);
    expect(normalizeChatCompletionRequest({ ...base, temperature: 9 }).ok).toBe(false);
    expect(normalizeChatCompletionRequest({ ...base, max_tokens: 0 }).ok).toBe(false);
    expect(normalizeChatCompletionRequest("not an object").ok).toBe(false);
  });
});

describe("OpenAI-compatible gateway: model resolution", () => {
  it("resolves pinned provider/model identifiers from the platform catalogue only", () => {
    const ok = resolveGatewayModel("cerebras/llama3.1-8b");
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.routing).toEqual({ mode: "pinned", provider: "cerebras", model: "llama3.1-8b" });
  });

  it("rejects unknown providers, unknown models and upstream URLs as model names", () => {
    for (const bad of ["nope/gpt", "cerebras/not-a-model", "https://evil.example/v1", "../../etc"]) {
      const r = resolveGatewayModel(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("model_not_found");
    }
  });
});

describe("OpenAI-compatible gateway: responses", () => {
  const completion = { content: "Hello from ALAMINN", providerUsed: "cerebras" as const, modelUsed: "llama3.1-8b" };

  it("builds an OpenAI chat.completion object and exposes the actual provider used", () => {
    const body = buildChatCompletion(completion, "alamin-ai", 1700000000);
    expect(body.object).toBe("chat.completion");
    expect(body.id).toMatch(/^chatcmpl-/);
    expect(body.choices[0]).toEqual({ index: 0, message: { role: "assistant", content: "Hello from ALAMINN" }, finish_reason: "stop" });
    expect(body.x_alamin).toEqual({ provider: "cerebras", model: "llama3.1-8b" });
    expect(body).not.toHaveProperty("usage");
  });

  it("emits OpenAI-style SSE chunks ending with [DONE]", () => {
    const sse = buildChatCompletionSse(completion, "alamin-ai", 1700000000);
    const frames = sse.split("\n\n").filter(Boolean);
    expect(frames[frames.length - 1]).toBe("data: [DONE]");
    const chunks = frames.slice(0, -1).map((f) => JSON.parse(f.replace(/^data: /, "")));
    expect(chunks[0].choices[0].delta).toEqual({ role: "assistant" });
    expect(chunks[1].choices[0].delta).toEqual({ content: "Hello from ALAMINN" });
    expect(chunks[2].choices[0].finish_reason).toBe("stop");
    expect(chunks.every((c) => c.object === "chat.completion.chunk")).toBe(true);
  });

  it("lists only configured providers in model discovery and never leaks secrets", () => {
    const list = buildModelList(["cerebras"]);
    expect(list.object).toBe("list");
    const ids = list.data.map((m) => m.id);
    expect(ids[0]).toBe("alamin-ai");
    expect(ids.every((id) => id === "alamin-ai" || id.startsWith("cerebras/"))).toBe(true);
    expect(JSON.stringify(list)).not.toMatch(/api[_-]?key|https?:\/\//i);
  });

  it("uses the OpenAI error envelope with a correct error type", () => {
    expect(gatewayErrorBody({ status: 400, code: "invalid_request", message: "x" }).error.type).toBe("invalid_request_error");
    expect(gatewayErrorBody({ status: 502, code: "upstream_unavailable", message: "x" }).error.type).toBe("server_error");
  });
});
