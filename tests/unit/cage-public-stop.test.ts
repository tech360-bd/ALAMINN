import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  stop: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    governanceActionSeal: { updateMany: mocks.updateMany },
  },
}));
vi.mock("@/lib/agent/identity", () => ({
  ensureCanonicalAgentIdentity: vi.fn(),
}));
vi.mock("@/lib/personal-intelligence/crypto-envelope", () => ({
  isEmergencyStopActive: mocks.stop,
  decryptPersonalField: vi.fn(),
  encryptPersonalField: vi.fn(),
}));

import { consumeSingleUseExecutionSeal } from "@/lib/personal-intelligence/cage-governance";

const seal = {
  sealId: "seal-1",
  nonce: "nonce-1",
  keyId: "key-1",
  agentIdentityId: "agent-1",
  specialistId: "education_research_agent",
  toolName: "search_public_knowledge",
  trustBoundary: "public_visitor" as const,
  argsDigest: "digest",
  budgetScopeKey: "budget",
  receiptId: "receipt-1",
  issuedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  signatureBase64: "signature",
};

describe("CAGE Emergency Stop at seal consumption", () => {
  it.each(["public_visitor", "private_owner"] as const)("blocks a previously minted %s seal when stop is engaged", async (trustBoundary) => {
    mocks.stop.mockResolvedValue({ halted: true, reason: "security drill", updatedAt: null });
    await expect(consumeSingleUseExecutionSeal({
      seal: { ...seal, trustBoundary },
      expectedSpecialistId: seal.specialistId,
      expectedToolName: seal.toolName,
      expectedTrustBoundary: trustBoundary,
      actualArgs: { query: "public information" },
    })).rejects.toMatchObject({ code: "EMERGENCY_STOP_ACTIVE" });
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
});
