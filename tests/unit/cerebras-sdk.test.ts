import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  PinnedHttpRequestOptions,
  PinnedHttpResponse,
  PinnedStreamResponse,
} from "@/lib/security/ssrf";

type RequestOptions = PinnedHttpRequestOptions & { allowLocalInProd?: boolean };
type StreamOptions = {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  signal?: AbortSignal;
  allowLocalInProd?: boolean;
};
type RequestHandler = (url: string, options: RequestOptions) => Promise<PinnedHttpResponse>;
type StreamHandler = (url: string, options: StreamOptions) => Promise<PinnedStreamResponse>;

const transport = vi.hoisted(() => ({
  request: null as RequestHandler | null,
  stream: null as StreamHandler | null,
}));

vi.mock("@/lib/security/ssrf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/ssrf")>();
  return {
    ...actual,
    pinnedConfiguredRequest: (url: string, options: RequestOptions) =>
      transport.request ? transport.request(url, options) : actual.pinnedConfiguredRequest(url, options),
    pinnedConfiguredStream: (url: string, options: StreamOptions) =>
      transport.stream ? transport.stream(url, options) : actual.pinnedConfiguredStream(url, options),
  };
});

import {
  cerebrasSdkBaseUrl,
  createCerebrasClient,
  createCerebrasJsonCompletion,
  createCerebrasStreamCompletion,
} from "@/lib/ai/cerebras-sdk";
import {
  clearFreeRouterCache,
  runFreeAiRouter,
} from "@/lib/ai/free-router";
import type { OpenAiToolSchema } from "@/lib/ai/free-tools";
import {
  invalidateFreeAiSettingsCache,
} from "@/lib/ai/free-providers";
import {
  streamFreeAiRouter,
  type StreamEvent,
} from "@/lib/ai/free-router-stream";

const ENV_KEYS = [
  "CEREBRAS_API_KEY",
  "CEREBRAS_BASE_URL",
  "CEREBRAS_CUSTOM_HEADERS",
  "FREE_AI_PREFERRED_PROVIDER",
  "AI_PREFERRED_PROVIDER",
  "OLLAMA_BASE_URL",
  "UNOROUTER_API_KEY",
  "UNOROUTER_BASE_URL",
  "GROQ_API_KEY",
] as const;

function jsonResponse(body: unknown, status = 200): PinnedHttpResponse {
  return {
    status,
    headers: { "content-type": "application/json" },
    body: Buffer.from(JSON.stringify(body)),
    finalUrl: "https://api.cerebras.ai/v1/chat/completions",
  };
}

function eventStreamResponse(chunks: string[]): PinnedStreamResponse {
  return {
    status: 200,
    headers: { "content-type": "text/event-stream" },
    contentType: "text/event-stream",
    body: (async function* () {
      for (const chunk of chunks) yield Buffer.from(chunk);
    })(),
    cancel: vi.fn(),
    finalUrl: "https://api.cerebras.ai/v1/chat/completions",
  };
}

function completion(content: string) {
  return {
    id: "cmpl-test",
    object: "chat.completion",
    model: "llama3.1-8b",
    choices: [{ index: 0, message: { role: "assistant", content } }],
    usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
  };
}

const weatherTools: OpenAiToolSchema[] = [
  {
    type: "function",
    function: {
      name: "get_weather",
      description: "Read the current weather for a city.",
      parameters: {
        type: "object",
        properties: { city: { type: "string", description: "City name" } },
      },
    },
  },
];

afterEach(() => {
  transport.request = null;
  transport.stream = null;
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) delete process.env[key];
  invalidateFreeAiSettingsCache();
  clearFreeRouterCache();
});

describe("Cerebras official SDK adapter", () => {
  it("converts ALAMINN's /v1 base URLs without producing /v1/v1", () => {
    expect(cerebrasSdkBaseUrl("https://api.cerebras.ai/v1")).toBe("https://api.cerebras.ai");
    expect(cerebrasSdkBaseUrl("https://api.cerebras.ai/v1/")).toBe("https://api.cerebras.ai");
    expect(cerebrasSdkBaseUrl("https://example.com/custom")).toBe("https://example.com/custom");
  });

  it("uses resolved credentials and base URL, with no warming or SDK retries", async () => {
    process.env.CEREBRAS_API_KEY = "ambient-key-must-not-win";
    process.env.CEREBRAS_BASE_URL = "https://ambient.invalid/v1";
    process.env.CEREBRAS_CUSTOM_HEADERS = "Authorization: Bearer ambient-header\nX-Ambient: yes";
    let calls = 0;
    let capturedUrl = "";
    let capturedHeaders: Headers | undefined;
    let capturedBody = "";
    transport.request = async (url, options) => {
      calls++;
      capturedUrl = url;
      capturedHeaders = new Headers(options.headers);
      capturedBody = String(options.body);
      return jsonResponse(completion("resolved credential ok"));
    };

    const client = createCerebrasClient(
      { apiKey: "csk-resolved-test", baseUrl: "https://api.cerebras.ai/v1" },
      { stream: false, timeoutMs: 1_000 },
    );
    expect(client.maxRetries).toBe(0);
    expect(client.baseURL).toBe("https://api.cerebras.ai");

    const result = await createCerebrasJsonCompletion(
      client,
      { model: "llama3.1-8b", messages: [{ role: "user", content: "ping" }] },
      { timeoutMs: 1_000 },
    );
    expect(result).toMatchObject({ choices: [{ message: { content: "resolved credential ok" } }] });
    expect(calls).toBe(1); // constructor warming would add another request
    expect(capturedUrl).toBe("https://api.cerebras.ai/v1/chat/completions");
    expect(capturedHeaders?.get("authorization")).toBe("Bearer csk-resolved-test");
    expect(JSON.parse(capturedBody).stream).toBeUndefined();
  });

  it("keeps buffered SSE compatibility through the SDK text response path", async () => {
    process.env.CEREBRAS_API_KEY = "csk-stream-buffer-test";
    invalidateFreeAiSettingsCache();
    transport.request = async () => ({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: Buffer.from(
        'data: {"choices":[{"delta":{"content":"buffered "}}]}\n\n' +
          'data: {"choices":[{"delta":{"content":"SSE"}}]}\n\ndata: [DONE]\n\n',
      ),
      finalUrl: "https://api.cerebras.ai/v1/chat/completions",
    });

    const result = await runFreeAiRouter({
      messages: [{ role: "user", content: "ping" }],
      preferredProvider: "cerebras",
      stream: false,
    });
    expect(result.providerUsed).toBe("cerebras");
    expect(result.content).toBe("buffered SSE");
  });

  it("retains a custom ALAMINN base path when the SDK adds its own /v1", async () => {
    let capturedUrl = "";
    transport.request = async (url) => {
      capturedUrl = url;
      return jsonResponse(completion("custom path ok"));
    };
    const client = createCerebrasClient(
      { apiKey: "csk-custom-path", baseUrl: "https://example.com/custom" },
      { stream: false, timeoutMs: 1_000 },
    );
    await createCerebrasJsonCompletion(
      client,
      { model: "llama3.1-8b", messages: [{ role: "user", content: "ping" }] },
      { timeoutMs: 1_000 },
    );
    expect(capturedUrl).toBe("https://example.com/custom/chat/completions");
  });

  it("does not let the SDK retry a 500 response", async () => {
    let calls = 0;
    transport.request = async () => {
      calls++;
      return jsonResponse({ error: { message: "temporary failure" } }, 500);
    };
    const client = createCerebrasClient(
      { apiKey: "csk-retry-test", baseUrl: "https://api.cerebras.ai/v1" },
      { stream: false, timeoutMs: 1_000 },
    );
    await expect(
      createCerebrasJsonCompletion(
        client,
        { model: "llama3.1-8b", messages: [{ role: "user", content: "ping" }] },
        { timeoutMs: 1_000 },
      ),
    ).rejects.toMatchObject({ status: 500 });
    expect(calls).toBe(1);
  });

  it("bounds streamed error bodies before the SDK reads them", async () => {
    let produced = 0;
    const cancel = vi.fn();
    transport.stream = async () => ({
      status: 500,
      headers: { "content-type": "application/json" },
      contentType: "application/json",
      body: (async function* () {
        for (let index = 0; index < 10_000; index++) {
          produced++;
          yield Buffer.alloc(1024, 120);
        }
      })(),
      cancel,
      finalUrl: "https://api.cerebras.ai/v1/chat/completions",
    });
    const client = createCerebrasClient(
      { apiKey: "csk-error-bound", baseUrl: "https://api.cerebras.ai/v1" },
      { stream: true, timeoutMs: 1_000 },
    );
    await expect(
      createCerebrasStreamCompletion(
        client,
        { model: "llama3.1-8b", messages: [{ role: "user", content: "ping" }] },
        { timeoutMs: 1_000 },
      ),
    ).rejects.toMatchObject({ status: 500 });
    expect(produced).toBeLessThan(10);
    expect(cancel).toHaveBeenCalled();
  });

  it("preserves multi-step tool calls through the SDK", async () => {
    process.env.CEREBRAS_API_KEY = "csk-tool-test";
    invalidateFreeAiSettingsCache();
    const bodies: Array<Record<string, unknown>> = [];
    let calls = 0;
    transport.request = async (_url, options) => {
      calls++;
      bodies.push(JSON.parse(String(options.body)) as Record<string, unknown>);
      if (calls === 1) {
        return jsonResponse(
          {
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "",
                  tool_calls: [
                    {
                      id: "call-weather",
                      type: "function",
                      function: { name: "get_weather", arguments: '{"city":"Dhaka"}' },
                    },
                  ],
                },
              },
            ],
          },
          200,
        );
      }
      return jsonResponse(completion("weather tool completed"));
    };

    const result = await runFreeAiRouter({
      messages: [{ role: "user", content: "Please use the available tool." }],
      preferredProvider: "cerebras",
      tools: weatherTools,
      toolExecutor: async () => ({
        output: { temperatureC: 30 },
        trace: { tool: "get_weather", args: { city: "Dhaka" }, ok: true, summary: "ok", durationMs: 1 },
      }),
      bypassCache: true,
    });
    expect(result.content).toBe("weather tool completed");
    expect(result.toolTraces).toHaveLength(1);
    expect(bodies).toHaveLength(2);
    expect(bodies[0].tools).toBeDefined();
    expect(bodies[1].messages).toEqual(expect.arrayContaining([expect.objectContaining({ role: "tool" })]));
  });

  it("falls back to a no-tools request after a Cerebras 400 tool rejection", async () => {
    process.env.CEREBRAS_API_KEY = "csk-tool-fallback-test";
    invalidateFreeAiSettingsCache();
    const bodies: Array<Record<string, unknown>> = [];
    transport.request = async (_url, options) => {
      bodies.push(JSON.parse(String(options.body)) as Record<string, unknown>);
      if (bodies.length === 1) return jsonResponse({ error: { message: "tools unsupported" } }, 400);
      return jsonResponse(completion("plain completion"));
    };

    const result = await runFreeAiRouter({
      messages: [{ role: "user", content: "hello" }],
      preferredProvider: "cerebras",
      tools: weatherTools,
      toolExecutor: async () => ({
        output: {},
        trace: { tool: "get_weather", args: {}, ok: true, summary: "ok", durationMs: 1 },
      }),
      bypassCache: true,
    });
    expect(result.content).toBe("plain completion");
    expect(bodies).toHaveLength(2);
    expect(bodies[0].tools).toBeDefined();
    expect(bodies[1].tools).toBeUndefined();
    expect(bodies[1].tool_choice).toBeUndefined();
  });

  it("collects SDK streams in the router's buffered stream mode", async () => {
    process.env.CEREBRAS_API_KEY = "csk-buffered-sdk-stream";
    invalidateFreeAiSettingsCache();
    transport.stream = async () =>
      eventStreamResponse([
        'data: {"choices":[{"delta":{"content":"SDK "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"stream"}}]}\n\ndata: [DONE]\n\n',
      ]);
    const result = await runFreeAiRouter({
      messages: [{ role: "user", content: "ping" }],
      preferredProvider: "cerebras",
      stream: true,
      bypassCache: true,
    });
    expect(result.providerUsed).toBe("cerebras");
    expect(result.content).toBe("SDK stream");
  });

  it("preserves UTF-8 characters split across upstream chunks", async () => {
    process.env.CEREBRAS_API_KEY = "csk-unicode-test";
    invalidateFreeAiSettingsCache();
    const content = "Bangla বাংলা";
    const bytes = Buffer.from(
      `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`,
    );
    const split = bytes.indexOf(Buffer.from("ব")) + 1;
    expect(split).toBeGreaterThan(0);
    transport.stream = async () => ({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      contentType: "text/event-stream",
      body: (async function* () {
        yield bytes.subarray(0, split);
        await new Promise((resolve) => setTimeout(resolve, 10));
        yield bytes.subarray(split);
        yield Buffer.from("data: [DONE]\n\n");
      })(),
      cancel: vi.fn(),
      finalUrl: "https://api.cerebras.ai/v1/chat/completions",
    });

    const events: StreamEvent[] = [];
    for await (const event of streamFreeAiRouter({
      messages: [{ role: "user", content: "ping" }],
      preferredProvider: "cerebras",
    })) {
      events.push(event);
    }
    expect(
      events
        .filter((event) => event.type === "delta")
        .map((event) => (event as { content: string }).content)
        .join(""),
    ).toBe(content);
  });

  it("aborts the upstream SDK stream when the caller cancels", async () => {
    process.env.CEREBRAS_API_KEY = "csk-cancel-test";
    invalidateFreeAiSettingsCache();
    const controller = new AbortController();
    let release: () => void = () => undefined;
    let cancelled = false;
    const cancel = vi.fn(() => {
      cancelled = true;
      release();
    });
    transport.stream = async (_url, options) => {
      options.signal?.addEventListener("abort", cancel, { once: true });
      return {
        status: 200,
        headers: { "content-type": "text/event-stream" },
        contentType: "text/event-stream",
        body: (async function* () {
          yield Buffer.from(
            `data: ${JSON.stringify({ choices: [{ delta: { content: "word ".repeat(60) } }] })}\n\n`,
          );
          await new Promise<void>((resolve) => {
            release = resolve;
            if (cancelled) resolve();
          });
          if (cancelled) throw new Error("upstream cancelled");
        })(),
        cancel,
        finalUrl: "https://api.cerebras.ai/v1/chat/completions",
      };
    };

    const stream = streamFreeAiRouter({
      messages: [{ role: "user", content: "ping" }],
      preferredProvider: "cerebras",
      signal: controller.signal,
    });
    const first = await stream.next();
    expect(first.value).toMatchObject({ type: "delta" });
    controller.abort();
    await expect(stream.next()).rejects.toThrow();
    expect(cancel).toHaveBeenCalled();
  });

  it("streams SDK chunks through the existing router delta and usage semantics", async () => {
    process.env.CEREBRAS_API_KEY = "csk-stream-test";
    invalidateFreeAiSettingsCache();
    let capturedBody = "";
    transport.stream = async (_url, options) => {
      capturedBody = String(options.body);
      return eventStreamResponse([
        'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"Cerebras"}}]}\n\n',
        'data: {"choices":[{"delta":{}}],"usage":{"prompt_tokens":4,"completion_tokens":2,"total_tokens":6}}\n\n',
        "data: [DONE]\n\n",
      ]);
    };

    const events: StreamEvent[] = [];
    for await (const event of streamFreeAiRouter({
      messages: [{ role: "user", content: "ping" }],
      preferredProvider: "cerebras",
    })) {
      events.push(event);
    }
    const text = events
      .filter((event) => event.type === "delta")
      .map((event) => (event as { content: string }).content)
      .join("");
    expect(text).toBe("Hello Cerebras");
    expect(JSON.parse(capturedBody).stream).toBe(true);
    const done = events.at(-1);
    expect(done).toMatchObject({
      type: "done",
      providerUsed: "cerebras",
      usage: { promptTokens: 4, completionTokens: 2, totalTokens: 6 },
    });
  });

  it("does not retry a generic provider after HTTP 429 before fallback", async () => {
    process.env.UNOROUTER_API_KEY = "unorouter-429-test";
    process.env.UNOROUTER_BASE_URL = "https://unorouter.example/v1";
    process.env.GROQ_API_KEY = "groq-fallback-test";
    invalidateFreeAiSettingsCache();
    const urls: string[] = [];
    transport.request = async (url) => {
      urls.push(url);
      if (url.includes("unorouter.example")) {
        return jsonResponse({ error: { message: "rate limited" } }, 429);
      }
      return jsonResponse(completion("generic fallback completed"));
    };

    const result = await runFreeAiRouter({
      messages: [{ role: "user", content: "ping" }],
      preferredProvider: "unorouter",
      bypassCache: true,
    });
    expect(result.providerUsed).toBe("groq");
    expect(urls.filter((url) => url.includes("unorouter.example"))).toHaveLength(1);
    expect(urls.filter((url) => url.includes("api.groq.com"))).toHaveLength(1);
  });

  it("does not retry Cerebras after HTTP 429 before fallback", async () => {
    process.env.CEREBRAS_API_KEY = "csk-429-test";
    process.env.GROQ_API_KEY = "groq-cerebras-fallback-test";
    invalidateFreeAiSettingsCache();
    const urls: string[] = [];
    transport.request = async (url) => {
      urls.push(url);
      if (url.includes("api.cerebras.ai")) {
        return jsonResponse({ error: { message: "rate limited" } }, 429);
      }
      return jsonResponse(completion("Cerebras fallback completed"));
    };

    const result = await runFreeAiRouter({
      messages: [{ role: "user", content: "ping" }],
      preferredProvider: "cerebras",
      bypassCache: true,
    });
    expect(result.providerUsed).toBe("groq");
    expect(urls.filter((url) => url.includes("api.cerebras.ai"))).toHaveLength(1);
    expect(urls.filter((url) => url.includes("api.groq.com"))).toHaveLength(1);
  });
});
