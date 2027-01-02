import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  permission: vi.fn(),
  setting: vi.fn(),
  count: vi.fn(),
  agent: vi.fn(),
  audit: vi.fn(),
  stop: vi.fn(),
  resolveConversation: vi.fn(),
  loadContext: vi.fn(),
  appendMessage: vi.fn(),
  identity: vi.fn(),
  claim: vi.fn(),
  executionUpdate: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ requirePermission: m.permission }));
vi.mock("@/lib/db", () => ({ db: { setting: { findUnique: m.setting }, auditLog: { count: m.count }, agentExecution: { updateMany: m.executionUpdate } } }));
vi.mock("@/lib/agent/runtime", () => ({ runCanonicalAgentTurn: m.agent }));
vi.mock("@/lib/agent/identity", () => ({ ensureCanonicalAgentIdentity: m.identity }));
vi.mock("@/lib/personal-intelligence/crypto-envelope", () => ({ isEmergencyStopActive: m.stop }));
vi.mock("@/lib/ai/conversation-persistence", () => ({
  resolveAiConversation: m.resolveConversation,
  loadAiConversationContext: m.loadContext,
  appendAiConversationMessage: m.appendMessage,
  aiConversationRequestHash: vi.fn(() => "request-hash"),
  claimAiConversationExecution: m.claim,
}));
vi.mock("@/lib/admin-api-server", () => ({
  checkAdminRateLimit: () => ({ allowed: true }),
  writeAudit: m.audit,
  ok: (data: unknown) => Response.json({ success: true, data }),
  fail: (message: string, _errors: string[], status: number) => Response.json({ message }, { status }),
}));

import { POST } from "@/app/api/v1/admin/voice-realtime/route";

const post = (body: object) =>
  POST(new NextRequest("https://a.example/api/v1/admin/voice-realtime", { method: "POST", body: JSON.stringify(body) }));
const session = { action: "session", sdp: "v=0 offer-sdp-text" };

describe("realtime voice route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.unstubAllGlobals();
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    m.permission.mockResolvedValue({ denied: false, session: { userId: "u1", role: "ADMIN" } });
    m.setting.mockResolvedValue({ value: "true" });
    m.count.mockResolvedValue(0);
    m.stop.mockResolvedValue({ halted: false, reason: null, updatedAt: null });
    m.resolveConversation.mockResolvedValue({ conversationId: "conversation-1" });
    m.loadContext.mockResolvedValue({ messages: [], summary: null });
    m.appendMessage.mockResolvedValue({ id: "message-1", createdAt: new Date() });
    m.identity.mockResolvedValue({ id: "identity-1", status: "active" });
    m.claim.mockResolvedValue({ kind: "claimed", executionId: "execution-1" });
    m.executionUpdate.mockResolvedValue({ count: 1 });
  });

  it("refuses when switched off or over quota, without calling OpenAI", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    m.setting.mockResolvedValueOnce(null);
    expect((await post(session)).status).toBe(403);
    m.count.mockResolvedValue(999);
    expect((await post(session)).status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns only the SDP answer and never the key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("v=0 answer")));
    const res = await post(session);
    expect(await res.text()).toBe("v=0 answer");
    expect(m.audit).toHaveBeenCalledOnce();
  });

  it("runs questions through the agent with the caller's own role", async () => {
    m.agent.mockResolvedValue({ content: "answer", providerUsed: "test", modelUsed: "model" });
    const response = await post({ action: "ask", question: "status?", conversationId: "conversation-1" });
    expect(response.status).toBe(200);
    expect(m.resolveConversation).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", conversationId: "conversation-1" }));
    expect(m.loadContext).toHaveBeenCalledWith("conversation-1", { userId: "u1" });
    expect(m.agent.mock.calls[0][0]).toMatchObject({ userId: "u1", role: "ADMIN", history: [] });
    expect(m.appendMessage).toHaveBeenCalledTimes(2);
    expect(m.appendMessage).toHaveBeenCalledWith(expect.objectContaining({ executionId: "execution-1" }));
  });

  it("does not invoke the agent again for a duplicate idempotency key", async () => {
    m.claim.mockResolvedValue({ kind: "duplicate", executionId: "execution-1", requestHash: "request-hash" });
    const response = await post({ action: "ask", question: "status?", conversationId: "conversation-1", idempotencyKey: "voice-key-1" });
    expect(response.status).toBe(409);
    expect(m.agent).not.toHaveBeenCalled();
    expect(m.appendMessage).not.toHaveBeenCalled();
  });
});
