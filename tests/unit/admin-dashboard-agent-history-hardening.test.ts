import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

describe("admin dashboard agent history hardening", () => {
  it("route ignores client-supplied history and uses server-owned conversation history", () => {
    const route = read("src/app/api/v1/admin/ai-agent/chat/route.ts");
    expect(route).toContain("void data.history");
    expect(route).toContain("loadDashboardAgentHistory");
    expect(route).toContain("resolveDashboardAgentConversation");
    expect(route).toContain("appendDashboardAgentMessage");
    expect(route).toContain("history: serverHistory");
    expect(route).not.toMatch(/history:\s*data\.history/);
  });

  it("route enforces authenticated permission checks before resolving conversation", () => {
    const route = read("src/app/api/v1/admin/ai-agent/chat/route.ts");
    expect(route).toContain('requirePermission(req, "dashboard.view")');
    expect(route).toContain("hasPermission(guard.session.role, targetAgent.requiredPermission)");
    expect(route).toContain("conversation_not_found");
  });

  it("session helper scopes conversations to authenticated user and validates role", () => {
    const helper = read("src/lib/ai/dashboard-agent-chat-session.ts");
    expect(helper).toContain("userId: params.userId");
    expect(helper).toContain("archived: false");
    expect(helper).toContain("loadAiConversationContext");
    const context = read("src/lib/ai/conversation-context.ts");
    expect(context).toContain('message.role !== "user" && message.role !== "assistant"');
    expect(helper).toContain("DASHBOARD_AGENT_MAX_MESSAGES");
    expect(helper).toContain("DASHBOARD_AGENT_MAX_CONTEXT");
  });

  it("frontend no longer sends client history and sends conversationId", () => {
    const ui = read("src/components/admin/dashboard-ai-agent.tsx");
    expect(ui).not.toMatch(/history:\s*prevList\.slice/);
    expect(ui).toContain("conversationId: conversationIdsByAgent[target.id]");
    expect(ui).toContain("persistConversationId");
  });
});
