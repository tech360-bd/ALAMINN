import { describe, it, expect, vi, afterEach } from "vitest";

// Cerebras provider adapter contract tests.
// Endpoint shape is taken from the official Cerebras Node SDK (Apache-2.0,
// external-repos/cerebras-cloud-sdk-node, commit 9c275652b6149284dbd17e8b19d8b48179f65b7c):
// `POST {base}/v1/chat/completions`, Bearer auth, default base `https://api.cerebras.ai`.
// ALAMINN stores the base with the `/v1` suffix, so the request URL must be
// `https://api.cerebras.ai/v1/chat/completions`.

const ssrfBridge = vi.hoisted(() => ({ fn: null as ((url: string, init: {
  headers?: Record<string, string>;
  body?: string | Buffer;
  signal?: AbortSignal;
}) => Promise<unknown>) | null }));

vi.mock("@/lib/security/ssrf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/ssrf")>();
  return {
    ...actual,
    pinnedConfiguredRequest: (url: string, init: Parameters<typeof actual.pinnedConfiguredRequest>[1]) =>
      ssrfBridge.fn
        ? ssrfBridge.fn(url, init as { headers?: Record<string, string>; body?: string | Buffer; signal?: AbortSignal })
        : actual.pinnedConfiguredRequest(url, init),
  };
});

import {
  FREE_PROVIDER_MAP,
  invalidateFreeAiSettingsCache,
  validateProviderBaseUrl,
} from "@/lib/ai/free-providers";
import { clearFreeRouterCache, runFreeAiRouter } from "@/lib/ai/free-router";

const ENV_KEYS = [
  "CEREBRAS_API_KEY",
  "CEREBRAS_BASE_URL",
  "FREE_AI_PREFERRED_PROVIDER",
  "AI_PREFERRED_PROVIDER",
  "UNOROUTER_API_KEY",
  "GROQ_API_KEY",
  "GEMINI_API_KEY",
] as const;

async function bridgeToFetch(
  url: string,
  init: { headers?: Record<string, string>; body?: string | Buffer; signal?: AbortSignal },
) {
  const response = await fetch(url, {
    method: "POST",
    headers: init.headers,
    body: typeof init.body === "string" ? init.body : init.body ? new Uint8Array(init.body) : undefined,
    signal: init.signal,
  });
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    contentType: response.headers.get("content-type") ?? undefined,
    body: Buffer.from(await response.arrayBuffer()),
    finalUrl: url,
  };
}

afterEach(() => {
  ssrfBridge.fn = null;
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) delete process.env[key];
  invalidateFreeAiSettingsCache();
  clearFreeRouterCache();
});

describe("Cerebras provider adapter", () => {
  it("is registered as a key-required, tool-capable chat provider with SDK-consistent defaults", () => {
    const spec = FREE_PROVIDER_MAP.cerebras;
    expect(spec.requiresKey).toBe(true);
    expect(spec.envKeyNames).toEqual(["CEREBRAS_API_KEY"]);
    expect(spec.defaultBaseUrl).toBe("https://api.cerebras.ai/v1");
    expect(spec.supportsToolCalling).toBe(true);
    expect(spec.supportsEmbeddings).toBe(false);
    for (const model of [spec.models.fast, spec.models.flagship, spec.models.reasoning]) {
      expect(spec.models.all).toContain(model);
    }
  });

  it("rejects non-HTTPS, loopback, link-local and metadata overrides for the Cerebras base URL", () => {
    expect(validateProviderBaseUrl("cerebras", "http://api.cerebras.ai/v1").ok).toBe(false);
    expect(validateProviderBaseUrl("cerebras", "https://127.0.0.1/v1").ok).toBe(false);
    expect(validateProviderBaseUrl("cerebras", "https://169.254.169.254/v1").ok).toBe(false);
  });

  it("sends an authenticated POST to https://api.cerebras.ai/v1/chat/completions and returns the completion", async () => {
    ssrfBridge.fn = bridgeToFetch;
    process.env.CEREBRAS_API_KEY = "csk-unit-test-placeholder";
    process.env.FREE_AI_PREFERRED_PROVIDER = "cerebras";
    invalidateFreeAiSettingsCache();
    clearFreeRouterCache();

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "cmpl-test",
          object: "chat.completion",
          model: FREE_PROVIDER_MAP.cerebras.models.fast,
          choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "cerebras ok" } }],
          usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const res = await runFreeAiRouter({
      messages: [{ role: "user", content: "ping" }],
      stream: false,
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    expect(calledUrl).toBe("https://api.cerebras.ai/v1/chat/completions");
    const headers = calledInit?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer csk-unit-test-placeholder");
    const payload = JSON.parse(String(calledInit?.body));
    expect(FREE_PROVIDER_MAP.cerebras.models.all).toContain(payload.model);
    expect(res.providerUsed).toBe("cerebras");
    expect(res.content).toBe("cerebras ok");
  });
});
