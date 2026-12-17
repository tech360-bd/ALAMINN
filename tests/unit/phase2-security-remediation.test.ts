import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptToken, encryptToken } from "@/lib/social/crypto";
import { looksLikePlainText } from "@/lib/upload-validation";
import { isValidAnonymousSessionId } from "@/app/api/v1/higher-study/_lib/caller";
import { hashMcpToken, hashMcpTokenAsync } from "@/lib/personal-intelligence/mcp-server";
import { isMysqlUrl } from "@/lib/prisma-adapter";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Phase 2 — Crypto, upload validation, MCP, and session ID hardening", () => {
  it("social/crypto rejects truncated 4-byte AES-GCM tags and short IVs", () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "k".repeat(48));
    const ct = encryptToken("super-secret-oauth-token");
    expect(decryptToken(ct)).toBe("super-secret-oauth-token");

    const [version, ivB64, tagB64, dataB64] = ct.split(":");
    const tagBytes = Buffer.from(tagB64, "base64");
    const shortTag = tagBytes.subarray(0, 4).toString("base64");
    expect(decryptToken([version, ivB64, shortTag, dataB64].join(":"))).toBeNull();

    const ivBytes = Buffer.from(ivB64, "base64");
    const shortIv = ivBytes.subarray(0, 8).toString("base64");
    expect(decryptToken([version, shortIv, tagB64, dataB64].join(":"))).toBeNull();
  });

  it("looksLikePlainText accepts valid multibyte UTF-8 (Bangla) split across the 8 KB sample boundary", () => {
    // 8191 ASCII bytes + 3-byte Bangla char 'অ' (0xE0 0xA6 0x85) spanning index 8191..8193
    const prefix = Buffer.alloc(8191, 0x61); // 'a'
    const bangla = Buffer.from("অভিনন্দন", "utf8");
    const combined = Buffer.concat([prefix, bangla]);
    expect(looksLikePlainText(combined)).toBe(true);

    // Truncated trailing UTF-8 byte sequence at real EOF (<8 KB) MUST still be rejected
    const broken = Buffer.from([0x68, 0x69, 0xe0, 0xa6]);
    expect(looksLikePlainText(broken)).toBe(false);

    // NUL byte or ANSI ESC MUST still be rejected
    expect(looksLikePlainText(Buffer.from("hello\x00world"))).toBe(false);
    expect(looksLikePlainText(Buffer.from("hello\x1b[31mred"))).toBe(false);
  });

  it("hashMcpTokenAsync matches hashMcpToken output without changing stored hash format", async () => {
    const token = "mcp_live_0123456789abcdef0123456789abcdef0123456789abcdef";
    const syncHash = hashMcpToken(token);
    const asyncHash = await hashMcpTokenAsync(token);
    expect(asyncHash).toBe(syncHash);
    expect(asyncHash).toHaveLength(64);
  });

  it("isValidAnonymousSessionId rejects placeholders and trivial repeated-character IDs", () => {
    expect(isValidAnonymousSessionId("null")).toBe(false);
    expect(isValidAnonymousSessionId("undefined")).toBe(false);
    expect(isValidAnonymousSessionId("anonymous")).toBe(false);
    expect(isValidAnonymousSessionId("000000000000")).toBe(false);
    expect(isValidAnonymousSessionId("aaaaaaaa")).toBe(false);
    expect(isValidAnonymousSessionId("short")).toBe(false);
    expect(isValidAnonymousSessionId("sess_9f8e7d6c5b4a3210")).toBe(true);
  });

  it("isMysqlUrl recognizes both mysql:// and mysqls:// schemes", () => {
    expect(isMysqlUrl("mysql://u:p@host:3306/db")).toBe(true);
    expect(isMysqlUrl("mysqls://u:p@host:3306/db?sslmode=REQUIRED")).toBe(true);
    expect(isMysqlUrl("file:/app/db/custom.db")).toBe(false);
  });
});
