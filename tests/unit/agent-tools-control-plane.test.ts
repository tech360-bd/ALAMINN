import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai/free-tools", () => ({
  toolAcademicResearchLookup: vi.fn(),
  toolWebInstantSearch: vi.fn(),
  toolWikipediaLookup: vi.fn(),
}));
vi.mock("@/lib/agent/control-plane-audit", () => ({
  recordAgentControlEvent: vi.fn(),
}));
vi.mock("@/lib/personal-intelligence/crypto-envelope", () => ({
  isEmergencyStopActive: vi.fn(),
}));

import { toolWebInstantSearch } from "@/lib/ai/free-tools";
import { executeCanonicalAgentTool } from "@/lib/agent/tools";
import { recordAgentControlEvent } from "@/lib/agent/control-plane-audit";
import { isEmergencyStopActive } from "@/lib/personal-intelligence/crypto-envelope";

const context = {
  userId: "owner-1",
  role: "OWNER",
  capability: "jara" as const,
};

describe("canonical tool control-plane integration", () => {
  beforeEach(() => {
    vi.mocked(toolWebInstantSearch).mockReset();
    vi.mocked(recordAgentControlEvent).mockReset().mockResolvedValue(undefined);
    vi.mocked(isEmergencyStopActive).mockReset().mockResolvedValue({ halted: false, reason: null, updatedAt: null });
  });

  it("audits allowed research without recording tool arguments", async () => {
    vi.mocked(toolWebInstantSearch).mockResolvedValueOnce({ provider: "test", results: [] });
    const result = await executeCanonicalAgentTool("web_instant_search", { query: "programs", secret: "do-not-log" }, context);
    expect(result.trace.ok).toBe(true);
    const events = vi.mocked(recordAgentControlEvent).mock.calls.map(([event]) => event);
    expect(events.map((event) => event.outcome)).toEqual(["started", "succeeded"]);
    expect(events.every((event) => !("args" in event) && !("secret" in event))).toBe(true);
  });

  it("fails closed when the durable audit write fails", async () => {
    vi.mocked(recordAgentControlEvent).mockRejectedValueOnce(new Error("database unavailable"));
    await expect(executeCanonicalAgentTool("web_instant_search", { query: "programs" }, context)).rejects.toMatchObject({ code: "AUDIT_UNAVAILABLE" });
    expect(toolWebInstantSearch).not.toHaveBeenCalled();
  });

  it("rejects oversized provider output and records a failed execution", async () => {
    vi.mocked(toolWebInstantSearch).mockResolvedValueOnce({ provider: "test", text: "x".repeat(70_000) });
    await expect(executeCanonicalAgentTool("web_instant_search", { query: "programs" }, context)).rejects.toMatchObject({ code: "AGENT_RESULT_TOO_LARGE" });
    expect(vi.mocked(recordAgentControlEvent).mock.calls.map(([event]) => event.outcome)).toEqual(["started", "failed"]);
  });

  it("denies execution when the emergency stop is active", async () => {
    vi.mocked(isEmergencyStopActive).mockResolvedValueOnce({ halted: true, reason: "owner stop", updatedAt: null });
    const result = await executeCanonicalAgentTool("web_instant_search", { query: "programs" }, context);
    expect(result).toMatchObject({ output: { code: "EMERGENCY_STOP_ACTIVE" }, trace: { ok: false } });
    expect(toolWebInstantSearch).not.toHaveBeenCalled();
  });

  it("fails closed when emergency-stop state cannot be read", async () => {
    vi.mocked(isEmergencyStopActive).mockRejectedValueOnce(new Error("state unavailable"));
    const result = await executeCanonicalAgentTool("web_instant_search", { query: "programs" }, context);
    expect(result).toMatchObject({ output: { code: "EMERGENCY_STOP_ACTIVE" }, trace: { ok: false } });
    expect(toolWebInstantSearch).not.toHaveBeenCalled();
  });

  it("audits an unauthorized caller without invoking a provider", async () => {
    const result = await executeCanonicalAgentTool("web_instant_search", { query: "programs" }, { ...context, role: "VIEWER" });
    expect(result.trace.ok).toBe(false);
    expect(toolWebInstantSearch).not.toHaveBeenCalled();
    expect(vi.mocked(recordAgentControlEvent)).toHaveBeenCalledWith(expect.objectContaining({ outcome: "denied", code: "CALLER_NOT_AUTHORIZED" }));
  });
});
