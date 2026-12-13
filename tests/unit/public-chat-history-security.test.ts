import { describe, expect, it, vi, afterEach } from "vitest";
import {
  getPublicChatCookieName,
  hashPublicChatToken,
  PUBLIC_CHAT_MAX_CONTEXT_MESSAGES,
  PUBLIC_CHAT_MAX_MESSAGE_CHARS,
  sanitizePublicChatMessageContent,
} from "@/lib/ai/public-chat-session";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("public chat history security", () => {
  it("binds conversation ownership to a hashed opaque token (not raw token/id)", () => {
    const token = "a".repeat(43);
    const hash = hashPublicChatToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(token);
    expect(hashPublicChatToken(token)).toBe(hash);
    expect(hashPublicChatToken("b".repeat(43))).not.toBe(hash);
  });

  it("uses __Host- cookie name only in secure production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(getPublicChatCookieName(true)).toBe("__Host-alamin_public_chat");
    vi.stubEnv("NODE_ENV", "development");
    expect(getPublicChatCookieName(false)).toBe("alamin_public_chat");
  });

  it("caps stored/rendered message content length", () => {
    const long = "x".repeat(PUBLIC_CHAT_MAX_MESSAGE_CHARS + 50);
    expect(sanitizePublicChatMessageContent(long).length).toBe(PUBLIC_CHAT_MAX_MESSAGE_CHARS);
  });

  it("limits server-side context window", () => {
    expect(PUBLIC_CHAT_MAX_CONTEXT_MESSAGES).toBeLessThanOrEqual(12);
    expect(PUBLIC_CHAT_MAX_CONTEXT_MESSAGES).toBeGreaterThan(0);
  });
});
