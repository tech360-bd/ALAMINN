import { describe, expect, it, vi } from "vitest";
import {
  BanglaTtsError,
  buildBanglaSsml,
  DEFAULT_BANGLA_VOICE,
  MAX_TTS_CHARS,
  readBanglaTtsConfig,
  synthesizeBanglaSpeech,
  validateTtsInput,
  type SpeechRequestFn,
} from "@/lib/voice/bangla-tts";

const config = { key: "azure-test-key-0123456789", region: "eastus" };

function fakeRequest(status = 200, body: Buffer = Buffer.from("ID3mp3")) {
  const calls: Array<{ url: string; options: Record<string, unknown> }> = [];
  const fn = vi.fn(async (url: string, options: Record<string, unknown>) => {
    calls.push({ url, options });
    return { status, headers: {}, body, finalUrl: url } as never;
  });
  return { request: fn as unknown as SpeechRequestFn, calls };
}

describe("readBanglaTtsConfig", () => {
  it("returns null when the key or a valid region is missing", () => {
    expect(readBanglaTtsConfig({})).toBeNull();
    expect(readBanglaTtsConfig({ AZURE_SPEECH_KEY: "k" })).toBeNull();
    expect(readBanglaTtsConfig({ AZURE_SPEECH_KEY: "k", AZURE_SPEECH_REGION: "evil.example.com/x" })).toBeNull();
  });

  it("reads a valid key and region", () => {
    expect(readBanglaTtsConfig({ AZURE_SPEECH_KEY: " k ", AZURE_SPEECH_REGION: "EastUS" })).toEqual({ key: "k", region: "eastus" });
  });
});

describe("buildBanglaSsml", () => {
  it("escapes markup so user text cannot inject SSML or change the voice", () => {
    const ssml = buildBanglaSsml(`</voice><voice name="x">hi & <break/>`, "bn-BD-NabanitaNeural");
    expect(ssml).toContain(`<voice name="bn-BD-NabanitaNeural">&lt;/voice&gt;&lt;voice name=&quot;x&quot;&gt;hi &amp; &lt;break/&gt;</voice>`);
    expect(ssml.match(/<voice /g)).toHaveLength(1);
    expect(ssml).toContain(`xml:lang="bn-BD"`);
  });

  it("uses the India locale for bn-IN voices", () => {
    expect(buildBanglaSsml("নমস্কার", "bn-IN-BashkarNeural")).toContain(`xml:lang="bn-IN"`);
  });
});

describe("validateTtsInput", () => {
  it("accepts Bangla text and defaults the voice", () => {
    expect(validateTtsInput({ text: "  আপনাকে   স্বাগতম  " })).toEqual({ text: "আপনাকে স্বাগতম", voice: DEFAULT_BANGLA_VOICE });
  });

  it("rejects empty, oversized, non-string text and unknown voices", () => {
    expect(() => validateTtsInput({ text: "   " })).toThrow(BanglaTtsError);
    expect(() => validateTtsInput({ text: "a".repeat(MAX_TTS_CHARS + 1) })).toThrow(/1-800/);
    expect(() => validateTtsInput({ text: 5 })).toThrow(/required/);
    expect(() => validateTtsInput({ text: "hi", voice: "en-US-JennyNeural" })).toThrow(/unsupported voice/);
  });
});

describe("synthesizeBanglaSpeech", () => {
  it("sends SSML with the key header to the region host and returns mp3 audio", async () => {
    const { request, calls } = fakeRequest();
    const out = await synthesizeBanglaSpeech({ text: "স্বাগতম", voice: "bn-IN-TanishaaNeural" }, { config, request });
    expect(out.contentType).toBe("audio/mpeg");
    expect(out.audio.toString()).toBe("ID3mp3");
    expect(calls[0].url).toBe("https://eastus.tts.speech.microsoft.com/cognitiveservices/v1");
    const headers = calls[0].options.headers as Record<string, string>;
    expect(headers["Ocp-Apim-Subscription-Key"]).toBe(config.key);
    expect(headers["X-Microsoft-OutputFormat"]).toMatch(/mp3|mpeg/);
    expect(String(calls[0].options.body)).toContain(`<voice name="bn-IN-TanishaaNeural">স্বাগতম</voice>`);
    expect(calls[0].options.maxResponseBytes).toBeLessThanOrEqual(5 * 1024 * 1024);
  });

  it("reports not_configured with 503 and does not call the provider", async () => {
    const { request, calls } = fakeRequest();
    await expect(synthesizeBanglaSpeech({ text: "হ্যালো" }, { config: null, request })).rejects.toMatchObject({ code: "not_configured", status: 503 });
    expect(calls).toHaveLength(0);
  });

  it("maps a non-200 upstream response to a 502 without the key or response body", async () => {
    const { request } = fakeRequest(401, Buffer.from(`bad key ${config.key}`));
    const err = await synthesizeBanglaSpeech({ text: "হ্যালো" }, { config, request }).catch((e) => e);
    expect(err).toBeInstanceOf(BanglaTtsError);
    expect(err).toMatchObject({ code: "upstream_error", status: 502 });
    expect(err.message).toBe("Bangla voice provider returned HTTP 401");
    expect(err.message).not.toContain(config.key);
  });

  it("hides transport errors, which can echo request details", async () => {
    const request = (async () => {
      throw new Error(`connect failed to host with key ${config.key}`);
    }) as unknown as SpeechRequestFn;
    const err = await synthesizeBanglaSpeech({ text: "হ্যালো" }, { config, request }).catch((e) => e);
    expect(err.message).toBe("Bangla voice provider unreachable");
    expect(err.message).not.toContain(config.key);
  });

  it("treats an empty 200 body as an upstream error", async () => {
    const { request } = fakeRequest(200, Buffer.alloc(0));
    await expect(synthesizeBanglaSpeech({ text: "হ্যালো" }, { config, request })).rejects.toMatchObject({ code: "upstream_error" });
  });
});
