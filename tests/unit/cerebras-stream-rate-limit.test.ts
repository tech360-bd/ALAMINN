import { afterEach, describe, expect, it, vi } from "vitest";
import type { PinnedStreamResponse } from "@/lib/security/ssrf";

type StreamOptions = {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  signal?: AbortSignal;
  allowLocalInProd?: boolean;
};
type StreamHandler = (url: string, options: StreamOptions) => Promise<PinnedStreamResponse>;

const transport = vi.hoisted(() => ({
  stream: null as StreamHandler | null,
}));

vi.mock("@/lib/security/ssrf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/ssrf")>();
  return {
    ...actual,
    pinnedConfiguredStream: (url: string, options: StreamOptions) =>
      transport.stream ? transport.stream(url, options) : actual.pinnedConfiguredStream(url, options),
  };
});

import { invalidateFreeAiSettingsCache } from "@/lib/ai/free-providers";
import { streamFreeAiRouter, type StreamEvent } from "@/lib/ai/free-router-stream";

const ENV_KEYS = ["CEREBRAS_API_KEY", "GROQ_API_KEY"] as const;

function errorStream(url: string): PinnedStreamResponse {
  return {
    status: 429,
    headers: { "content-type": "application/json" },
    contentType: "application/json",
    body: (async function* () {
      yield Buffer.from(JSON.stringify({ error: { message: "rate limited" } }));
    })(),
    cancel: vi.fn(),
    finalUrl: url,
  };
}

function successStream(url: string): PinnedStreamResponse {
  return {
    status: 200,
    headers: { "content-type": "text/event-stream" },
    contentType: "text/event-stream",
    body: (async function* () {
      yield Buffer.from(
        `data: ${JSON.stringify({ choices: [{ delta: { content: "stream fallback" } }] })}\n\n`,
      );
      yield Buffer.from("data: [DONE]\n\n");
    })(),
    cancel: vi.fn(),
    finalUrl: url,
  };
}

async function collectStream(): Promise<StreamEvent[]> {
  const events: StreamEvent[] = [];
  for await (const event of streamFreeAiRouter({
    messages: [{ role: "user", content: "ping" }],
    preferredProvider: "cerebras",
  })) {
    events.push(event);
  }
  return events;
}

afterEach(() => {
  transport.stream = null;
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) delete process.env[key];
  invalidateFreeAiSettingsCache();
});

describe("Cerebras streaming rate-limit cooldown", () => {
  it("falls back once and skips the rate-limited provider on the next request", async () => {
    process.env.CEREBRAS_API_KEY = "csk-stream-429-test";
    process.env.GROQ_API_KEY = "groq-stream-fallback-test";
    invalidateFreeAiSettingsCache();
    let cerebrasCalls = 0;
    let groqCalls = 0;
    transport.stream = async (url) => {
      if (url.includes("api.cerebras.ai")) {
        cerebrasCalls++;
        return errorStream(url);
      }
      groqCalls++;
      return successStream(url);
    };

    const first = await collectStream();
    expect(first.at(-1)).toMatchObject({ type: "done", providerUsed: "groq" });
    expect(cerebrasCalls).toBe(1);
    expect(groqCalls).toBe(1);

    const second = await collectStream();
    expect(second.at(-1)).toMatchObject({ type: "done", providerUsed: "groq" });
    expect(cerebrasCalls).toBe(1);
    expect(groqCalls).toBe(2);
  });
});
