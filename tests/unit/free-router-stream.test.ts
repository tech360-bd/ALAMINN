/**
 * Token-level streaming through the real platform router, against a real
 * loopback OpenAI-compatible upstream (node:http). No HTTP layer is mocked.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { invalidateFreeAiSettingsCache } from "@/lib/ai/free-providers";
import {
  GuardrailHoldback,
  STREAM_GUARDRAIL_WINDOW,
  StreamSetupError,
  parseStreamPayload,
  streamFreeAiRouter,
  visibleStreamText,
  type StreamEvent,
} from "@/lib/ai/free-router-stream";
import { applySafetyGuardrails } from "@/lib/whatsapp/agent";

type Script = (res: http.ServerResponse, req: http.IncomingMessage) => void | Promise<void>;
let script: Script = () => undefined;
let lastRequestBody = "";
let closedEarly = false;
let server: http.Server;
let port = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      lastRequestBody = body;
      void script(res, req);
    });
    req.on("close", () => {
      if (!res.writableEnded) closedEarly = true;
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

afterEach(() => {
  delete process.env.OLLAMA_BASE_URL;
  invalidateFreeAiSettingsCache();
  closedEarly = false;
});

function useOllama() {
  process.env.OLLAMA_BASE_URL = `http://127.0.0.1:${port}/v1`;
  invalidateFreeAiSettingsCache();
}

function sse(res: http.ServerResponse) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  return (payload: unknown) => res.write(`data: ${typeof payload === "string" ? payload : JSON.stringify(payload)}\n\n`);
}

const delta = (content: string) => ({ choices: [{ delta: { content } }] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function collect(gen: AsyncGenerator<StreamEvent>) {
  const events: StreamEvent[] = [];
  for await (const e of gen) events.push(e);
  return events;
}

describe("visibleStreamText", () => {
  it("removes completed think blocks", () => {
    expect(visibleStreamText("<think>plan</think>Answer", true)).toBe("Answer");
  });

  it("hides an unclosed think block until it closes", () => {
    expect(visibleStreamText("Hi <think>still thinking", true)).toBe("Hi ");
  });

  it("holds back a partial tag while streaming but releases it at the end", () => {
    expect(visibleStreamText("Hello <th")).toBe("Hello ");
    expect(visibleStreamText("Hello <th", true)).toBe("Hello <th");
  });
});

describe("GuardrailHoldback", () => {
  it("rewrites a forbidden phrase that arrives split across many chunks", () => {
    const holdback = new GuardrailHoldback();
    const filler = "x".repeat(STREAM_GUARDRAIL_WINDOW * 2) + " ";
    let out = "";
    out += holdback.push(filler);
    for (const piece of ["You will definitely", " get the scholarship. ", "Thanks"]) out += holdback.push(piece);
    out += holdback.flush();
    expect(out).not.toMatch(/you will definitely get/i);
    expect(out).toBe(applySafetyGuardrails(filler + "You will definitely get the scholarship. Thanks"));
  });

  it("releases nothing until the window is full", () => {
    const holdback = new GuardrailHoldback();
    expect(holdback.push("short")).toBe("");
    expect(holdback.flush()).toBe("short");
  });
});

describe("parseStreamPayload", () => {
  it("reads content, usage and [DONE]", () => {
    expect(parseStreamPayload(JSON.stringify(delta("a")))).toEqual({ content: "a", usage: undefined });
    expect(parseStreamPayload("[DONE]")).toEqual({ done: true });
    expect(parseStreamPayload("not json")).toEqual({});
    expect(
      parseStreamPayload(JSON.stringify({ choices: [{ delta: {} }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })).usage,
    ).toEqual({ promptTokens: 3, completionTokens: 2, totalTokens: 5 });
  });
});

describe("streamFreeAiRouter against a real upstream", () => {
  it("forwards tokens as separate deltas in order, then a done event with usage", async () => {
    useOllama();
    const long = (ch: string) => ch.repeat(STREAM_GUARDRAIL_WINDOW + 20) + " ";
    script = (res) => {
      const send = sse(res);
      send(delta(long("a")));
      setTimeout(() => send(delta(long("b"))), 20);
      setTimeout(() => send(delta("end")), 40);
      setTimeout(() => {
        send({ choices: [{ delta: {} }], usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 } });
        res.write("data: [DONE]\n\n");
        res.end();
      }, 60);
    };
    const events = await collect(streamFreeAiRouter({ messages: [{ role: "user", content: "hi" }], preferredProvider: "ollama" }));
    const deltas = events.filter((e) => e.type === "delta").map((e) => (e as { content: string }).content);
    expect(deltas.length).toBeGreaterThanOrEqual(2);
    expect(deltas.join("")).toBe(long("a") + long("b") + "end");
    const done = events[events.length - 1];
    expect(done.type).toBe("done");
    if (done.type === "done") {
      expect(done.providerUsed).toBe("ollama");
      expect(done.usage).toEqual({ promptTokens: 4, completionTokens: 3, totalTokens: 7 });
    }
    expect(JSON.parse(lastRequestBody).stream).toBe(true);
  });

  it("delivers the first delta before the upstream has finished (true streaming)", async () => {
    useOllama();
    const arrivals: number[] = [];
    const first = "word ".repeat(60);
    script = (res) => {
      const send = sse(res);
      send(delta(first));
      setTimeout(() => send(delta("second")), 250);
      setTimeout(() => {
        res.write("data: [DONE]\n\n");
        res.end();
      }, 260);
    };
    const started = Date.now();
    for await (const e of streamFreeAiRouter({ messages: [{ role: "user", content: "hi" }], preferredProvider: "ollama" })) {
      if (e.type === "delta") arrivals.push(Date.now() - started);
    }
    // The first text is released while the upstream is still open (the 250 ms gap
    // precedes the rest). Text in the guardrail window is released later, at the end.
    expect(arrivals.length).toBeGreaterThanOrEqual(1);
    expect(arrivals[0]).toBeLessThan(200);
  });

  it("never forwards <think> reasoning", async () => {
    useOllama();
    script = (res) => {
      const send = sse(res);
      send(delta("<think>private plan"));
      send(delta(" continues</think>Public "));
      send(delta("answer"));
      res.write("data: [DONE]\n\n");
      res.end();
    };
    const events = await collect(streamFreeAiRouter({ messages: [{ role: "user", content: "hi" }], preferredProvider: "ollama" }));
    const text = events.filter((e) => e.type === "delta").map((e) => (e as { content: string }).content).join("");
    expect(text).toBe("Public answer");
    expect(text).not.toContain("private plan");
  });

  it("reports a pre-output provider failure as a setup error with the trail, not partial output", async () => {
    useOllama();
    script = (res) => {
      res.writeHead(500, { "content-type": "application/json" });
      res.end('{"error":"internal"}');
    };
    const gen = streamFreeAiRouter({ messages: [{ role: "user", content: "hi" }], preferredProvider: "ollama" });
    await expect(collect(gen)).rejects.toBeInstanceOf(StreamSetupError);
  });

  it("does not switch provider after output has started; the error is raised to the caller", async () => {
    useOllama();
    script = (res) => {
      const send = sse(res);
      send(delta("word ".repeat(80)));
      setTimeout(() => res.destroy(), 30);
    };
    const events: StreamEvent[] = [];
    let thrown: unknown = null;
    try {
      for await (const e of streamFreeAiRouter({ messages: [{ role: "user", content: "hi" }], preferredProvider: "ollama" })) {
        events.push(e);
      }
    } catch (e) {
      thrown = e;
    }
    expect(events.some((e) => e.type === "delta")).toBe(true);
    expect(thrown).not.toBeNull();
    expect(thrown).not.toBeInstanceOf(StreamSetupError);
  });

  it("closes the upstream connection when the caller aborts", async () => {
    useOllama();
    const controller = new AbortController();
    script = (res) => {
      const send = sse(res);
      send(delta("word ".repeat(80)));
      // Never finishes: the test aborts the caller instead.
      const keepalive = setInterval(() => send(delta(" ")), 20);
      res.on("close", () => clearInterval(keepalive));
    };
    const gen = streamFreeAiRouter({ messages: [{ role: "user", content: "hi" }], preferredProvider: "ollama", signal: controller.signal });
    const first = await gen.next();
    expect(first.value).toMatchObject({ type: "delta" });
    controller.abort();
    await expect(gen.next()).rejects.toThrow();
    await sleep(100);
    expect(closedEarly).toBe(true);
  });

  it("reports no provider when none is configured", async () => {
    // No OLLAMA_BASE_URL in this test: nothing streamable is configured.
    invalidateFreeAiSettingsCache();
    await expect(collect(streamFreeAiRouter({ messages: [{ role: "user", content: "hi" }] }))).rejects.toBeInstanceOf(StreamSetupError);
  });
});
