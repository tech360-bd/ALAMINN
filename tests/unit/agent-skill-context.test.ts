import { describe, expect, it, vi } from "vitest";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { agentSkillPackage: { findMany } } }));

import { buildActiveSkillContext } from "@/lib/agent/skill-context";

describe("active skill context", () => {
  it("lists only active, approved skills", async () => {
    findMany.mockResolvedValue([{ name: "Hindsight", description: "Lessons" }]);
    expect(await buildActiveSkillContext()).toContain("Hindsight");
    expect(findMany.mock.calls[0][0].where).toEqual({ approvalStatus: "active", securityReviewStatus: "approved" });
  });

  it("adds nothing when there are no skills or the lookup fails", async () => {
    findMany.mockResolvedValue([]);
    expect(await buildActiveSkillContext()).toBe("");
    findMany.mockRejectedValue(new Error("down"));
    expect(await buildActiveSkillContext()).toBe("");
  });
});
