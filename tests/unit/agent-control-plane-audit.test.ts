import { describe, expect, it, vi } from "vitest";

const create = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ db: { auditLog: { create } } }));

import { recordAgentControlEvent } from "@/lib/agent/control-plane-audit";

describe("agent control-plane audit adapter", () => {
  it("persists bounded metadata without arguments or credentials", async () => {
    create.mockResolvedValueOnce({ id: "audit-1" });
    await recordAgentControlEvent({
      actorId: "owner-1",
      category: "research",
      tool: "web_instant_search",
      resourceClass: "public_research",
      outcome: "started",
      code: "POLICY_ALLOW",
      durationMs: 12,
    });
    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0][0].data;
    expect(data).toMatchObject({ actorId: null, action: "agent.control_plane", resource: "agent_tool", resourceId: "web_instant_search" });
    const meta = JSON.parse(data.meta);
    expect(meta).toMatchObject({ actorId: "owner-1", category: "research", outcome: "started", code: "POLICY_ALLOW" });
    expect(meta).not.toHaveProperty("args");
    expect(meta).not.toHaveProperty("query");
    expect(meta).not.toHaveProperty("secret");
  });
});
