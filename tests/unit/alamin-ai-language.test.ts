import { describe, it, expect } from "vitest";
import {
  BANGLA_FALLBACK_REPLY,
  BANGLA_GREETING,
  BANGLA_SUGGESTIONS,
  detectLanguage,
  pickVoiceForLanguage,
  speechLangFor,
} from "@/lib/alamin-ai/language";

describe("detectLanguage", () => {
  it("detects Bengali script as Bangla", () => {
    expect(detectLanguage("ALO AI কি?")).toBe("bn");
    expect(detectLanguage("আমি একটি সার্ভিস চাই")).toBe("bn");
    expect(detectLanguage("ধন্যবাদ")).toBe("bn");
  });

  it("detects Banglish (transliterated) with 2+ tokens", () => {
    expect(detectLanguage("ami ekta service chai")).toBe("bn");
    expect(detectLanguage("apni ki automation korte parben?")).toBe("bn");
  });

  it("defaults to English", () => {
    expect(detectLanguage("What services are available?")).toBe("en");
    expect(detectLanguage("")).toBe("en");
    expect(detectLanguage("Can you automate my business?")).toBe("en");
  });
});

describe("speech helpers", () => {
  it("maps languages to speech locales", () => {
    expect(speechLangFor("bn")).toBe("bn-BD");
    expect(speechLangFor("en")).toBe("en-US");
  });

  it("picks the Bangla voice when available", () => {
    const voices = [
      { lang: "en-US", name: "Google US English", default: true },
      { lang: "bn-BD", name: "Google বাংলা" },
      { lang: "en-GB", name: "Google UK English" },
    ];
    expect(pickVoiceForLanguage(voices, "bn")?.name).toBe("Google বাংলা");
    expect(pickVoiceForLanguage(voices, "en")?.name).toBe("Google US English");
  });

  it("falls back gracefully (prefix match, then default, then first)", () => {
    const voices = [{ lang: "bn-IN", name: "Some Bangla voice" }];
    expect(pickVoiceForLanguage(voices, "bn")?.name).toBe("Some Bangla voice");
    expect(pickVoiceForLanguage([], "bn")).toBeUndefined();
  });

  it("ships Bangla UI strings", () => {
    expect(BANGLA_GREETING).toContain("আলামিন AI");
    expect(BANGLA_FALLBACK_REPLY.length).toBeGreaterThan(20);
    expect(BANGLA_SUGGESTIONS.length).toBeGreaterThanOrEqual(5);
    for (const s of BANGLA_SUGGESTIONS) expect(s).toMatch(/[ঀ-৿]/);
  });
});
