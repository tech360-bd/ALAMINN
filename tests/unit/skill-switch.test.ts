import { beforeEach, describe, expect, it, vi } from "vitest";

const { count, findUnique, upsert } = vi.hoisted(() => ({
  count: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: { agentSkillPackage: { count, findUnique, upsert } } }));
vi.mock("@/lib/agent/identity", () => ({
  ensureCanonicalAgentIdentity: async () => ({ id: "alaminn-agent" }),
}));

import { BUILTIN_SKILL_SEEDS, isSkillActive } from "@/lib/personal-intelligence/skill-registry";

describe("skill switch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    upsert.mockResolvedValue({});
    count.mockResolvedValue(BUILTIN_SKILL_SEEDS.length);
  });

  it("is on only for an active, approved skill", async () => {
    findUnique.mockResolvedValue({ approvalStatus: "active", securityReviewStatus: "approved" });
    expect(await isSkillActive("session-hindsight")).toBe(true);
    findUnique.mockResolvedValue({ approvalStatus: "revoked", securityReviewStatus: "rejected" });
    expect(await isSkillActive("session-hindsight")).toBe(false);
    findUnique.mockResolvedValue(null);
    expect(await isSkillActive("session-hindsight")).toBe(false);
  });

  it("seeds missing built-ins even when custom skills exist", async () => {
    count.mockResolvedValue(BUILTIN_SKILL_SEEDS.length - 3);
    findUnique.mockResolvedValue(null);
    await isSkillActive("session-hindsight");
    expect(upsert).toHaveBeenCalledTimes(BUILTIN_SKILL_SEEDS.length);
    expect(count.mock.calls[0][0].where.slug.in).toHaveLength(BUILTIN_SKILL_SEEDS.length);
  });
});
