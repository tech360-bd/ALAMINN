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
  isEmergencyStopActive: vi.fn().mockResolvedValue({ halted: false, reason: null, updatedAt: null }),
}));

import { toolWebInstantSearch } from "@/lib/ai/free-tools";
import { executeCanonicalAgentTool, getCanonicalAgentTools } from "@/lib/agent/tools";

describe("canonical Agent research tools", () => {
  beforeEach(() => vi.mocked(toolWebInstantSearch).mockReset());

  it("offers read-only research tools only to the Jara capability with chat permission", () => {
    expect(getCanonicalAgentTools("general", "OWNER")).toEqual([]);
    expect(getCanonicalAgentTools("maya", "OWNER")).toEqual([]);
    expect(getCanonicalAgentTools("jara", "VIEWER")).toEqual([]);
    expect(getCanonicalAgentTools("jara", "OWNER").map((tool) => tool.function.name)).toEqual([
      "web_instant_search",
      "wikipedia_lookup",
      "academic_research_lookup",
    ]);
  });

  it("re-checks permissions in the executor and never calls a tool for an unauthorized role", async () => {
    const result = await executeCanonicalAgentTool("web_instant_search", { query: "education" }, {
      userId: "viewer-1",
      role: "VIEWER",
      capability: "jara",
    });
    expect(result.trace.ok).toBe(false);
    expect(result.output).toMatchObject({ error: "Caller is not authorized to use this Agent tool." });
    expect(toolWebInstantSearch).not.toHaveBeenCalled();
  });

  it("bounds queries and persists only valid HTTPS source links returned by the tool", async () => {
    vi.mocked(toolWebInstantSearch).mockResolvedValueOnce({
      provider: "test search",
      results: [
        { title: "Official source", url: "https://example.edu/page", snippet: "untrusted page text" },
        { title: "Insecure", url: "http://example.edu/page" },
        { title: "Script", url: "javascript:alert(1)" },
      ],
    });
    const controller = new AbortController();
    const result = await executeCanonicalAgentTool("web_instant_search", { query: `  ${"A".repeat(310)}\n` }, {
      userId: "owner-1",
      role: "OWNER",
      capability: "jara",
      signal: controller.signal,
    });
    expect(toolWebInstantSearch).toHaveBeenCalledWith("A".repeat(300), controller.signal);
    expect(result.trace).toMatchObject({ ok: true, sources: [{ title: "Official source", url: "https://example.edu/page" }] });
    expect(result.output).toMatchObject({ _safety: expect.stringContaining("untrusted data") });
  });

  it("does not describe a failed external lookup as successful", async () => {
    vi.mocked(toolWebInstantSearch).mockResolvedValueOnce({ provider: "test search", note: "offline" });
    const result = await executeCanonicalAgentTool("web_instant_search", { query: "education research" }, {
      userId: "owner-1",
      role: "OWNER",
      capability: "jara",
    });
    expect(result.trace.ok).toBe(false);
    expect(result.trace.sources).toBeUndefined();
  });

  it("fails closed when a provider requests a tool outside the registry", async () => {
    await expect(executeCanonicalAgentTool("create_followup_task", { title: "do something" }, {
      userId: "owner-1",
      role: "OWNER",
      capability: "jara",
    })).rejects.toThrow("Canonical Agent tool is not registered");
    expect(toolWebInstantSearch).not.toHaveBeenCalled();
  });
});
