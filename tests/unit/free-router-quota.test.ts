/**
 * The real streaming router against a real loopback upstream, with an
 * owner-set daily quota. The Setting table is replaced by an in-memory fake.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/db", () => ({
  db: {
    setting: {
      findUnique: async ({ where }: { where: { key: string } }) =>
        store.has(where.key) ? { key: where.key, value: store.get(where.key) } : null,
      upsert: async ({ where, create, update }: { where: { key: string }; create: { value: string }; update: { value: string } }) => {
        store.set(where.key, store.has(where.key) ? update.value : create.value);
        return null;
      },
    },
  },
}));

import { invalidateFreeAiSettingsCache } from "@/lib/ai/free-providers";
import { streamFreeAiRouter, StreamSetupError, type StreamEvent } from "@/lib/ai/free-router-stream";

let server: http.Server;
let port = 0;
let hits = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      hits++;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "hello there" } }] })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  store.clear();
  hits = 0;
  process.env.OLLAMA_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.ALAMIN_FREE_QUOTA_RULES = JSON.stringify([{ providerId: "ollama", window: "day", unit: "requests", limit: 1 }]);
  invalidateFreeAiSettingsCache();
});

async function run() {
  const events: StreamEvent[] = [];
  for await (const e of streamFreeAiRouter({ messages: [{ role: "user", content: "hi" }], preferredProvider: "ollama" })) events.push(e);
  return events;
}

describe("streaming router with an owner quota", () => {
  it("serves the first call, then skips the exhausted provider with the reason in the trail", async () => {
    const first = await run();
    expect(first.at(-1)?.type).toBe("done");
    expect(hits).toBe(1);
    const requestKeys = [...store.keys()].filter((k) => k.startsWith("ai.quota.ollama.day.requests."));
    expect(requestKeys.length).toBeGreaterThan(0);
    expect(
      requestKeys.reduce((total, key) => total + Number(store.get(key) ?? 0), 0)
    ).toBe(1); // one completed upstream call, not one per terminal event branch

    let err: unknown = null;
    try {
      await run();
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(StreamSetupError);
    expect(hits).toBe(1); // upstream was not contacted again
    const trail = (err as StreamSetupError).fallbackTrail;
    expect(trail.some((t) => t.provider === "ollama" && t.status === "skipped" && /Quota day\/requests exhausted \(1\/1\)/.test(t.detail ?? ""))).toBe(true);
  });

  it("works normally with no rules configured", async () => {
    delete process.env.ALAMIN_FREE_QUOTA_RULES;
    await run();
    await run();
    expect(hits).toBe(2);
  });

  it("fails open with invalid rules JSON, so routing is not blocked by configuration typos", async () => {
    process.env.ALAMIN_FREE_QUOTA_RULES = "{not json";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await run();
    expect(hits).toBe(1);
    expect(warn.mock.calls.flat().join(" ")).toContain("not valid JSON");
    warn.mockRestore();
  });
});
