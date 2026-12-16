import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

describe("public chat history hardening", () => {
  it("alamin-ai public chat does not accept or forward client-supplied history", () => {
    const route = read("src/app/api/alamin-ai/chat/route.ts");
    // Accepts `history: z.unknown().optional()` solely for backward compatibility and ignores it.
    expect(route).not.toMatch(/history\s*:\s*z\.array/);
    expect(route).not.toMatch(/body\.history/);
    expect(route).not.toMatch(/parsed\.data\.history/);
    expect(route).toContain("the browser never supplies prior messages");
    expect(route).toContain("visitorOwnerKey");
    expect(route).toContain("buildServerHistory");
    expect(route).toContain("alo_public_visitor");
  });

  it("alamin-ai public chat persists only server-controlled user/assistant roles", () => {
    const session = read("src/lib/ai/public-chat-session.ts");
    expect(session).toContain('if (params.role !== "user" && params.role !== "assistant")');
    expect(session).toContain("sessionTokenHash");
    expect(session).toContain("PUBLIC_CHAT_MAX_MESSAGES");
    expect(session).toContain("PUBLIC_CHAT_MAX_CONTEXT_MESSAGES");
  });

  it("higher-study advisor does not forward client history to the model", () => {
    const route = read("src/app/api/v1/higher-study/advisor/chat/route.ts");
    expect(route).not.toMatch(/\.\.\.history\.map/);
    expect(route).toContain("client-submitted history is untrusted");
    expect(route).toContain("void parsed.history");
  });

  it("whatsapp web-preview does not forward client history to the agent", () => {
    const route = read("src/app/api/v1/whatsapp/chat/route.ts");
    expect(route).not.toMatch(/body\.history\s*as/);
    expect(route).toContain("do not trust client-submitted history");
    expect(route).toContain("history: []");
  });

  it("public chat frontend no longer sends history", () => {
    const ui = read("src/components/alamin-ai/PublicChat.tsx");
    expect(ui).not.toMatch(/history,\s*\n\s*visitorId/);
    expect(ui).not.toMatch(/const history = messages\.slice/);
    expect(ui).toContain("Server-side conversation: ownership comes from the HttpOnly cookie");
  });
});
