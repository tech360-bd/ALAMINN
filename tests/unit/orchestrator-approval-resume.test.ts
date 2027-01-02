import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  evaluate: vi.fn(),
  consume: vi.fn(),
  stop: vi.fn(),
  createCommitment: vi.fn(),
  contactCount: vi.fn(),
  inquiryCount: vi.fn(),
  projectCount: vi.fn(),
  taskCount: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    orchestrationRun: { findFirst: mocks.findFirst, update: mocks.update },
    contact: { count: mocks.contactCount },
    inquiry: { count: mocks.inquiryCount },
    project: { count: mocks.projectCount },
    task: { count: mocks.taskCount },
  },
}));
vi.mock("@/lib/personal-intelligence/cage-governance", () => ({
  evaluateAndMintExecutionSeal: mocks.evaluate,
  consumeSingleUseExecutionSeal: mocks.consume,
}));
vi.mock("@/lib/personal-intelligence/crypto-envelope", () => ({
  isEmergencyStopActive: mocks.stop,
}));
vi.mock("@/lib/agent/identity", () => ({
  ensureCanonicalAgentIdentity: vi.fn(async () => ({ id: "alaminn-agent" })),
}));
vi.mock("@/lib/personal-intelligence/accountability-engine", () => ({
  createCommitment: mocks.createCommitment,
  generateAccountabilityBriefing: vi.fn(),
}));
vi.mock("@/lib/personal-intelligence/meeting-intelligence", () => ({
  getMeetingById: vi.fn(),
  listMeetings: vi.fn(),
}));
vi.mock("@/lib/personal-intelligence/knowledge-library", () => ({
  KNOWLEDGE_COLLECTIONS: ["public", "private_owner", "operational"],
  KNOWLEDGE_SOURCE_TYPES: ["markdown", "url"],
  checkKnowledgeFreshness: vi.fn(),
  fetchPinnedHttpsText: vi.fn(),
  ingestKnowledgeSource: vi.fn(),
  retrieveHybridKnowledge: vi.fn(),
}));
vi.mock("@/lib/personal-intelligence/memory-engine", () => ({ listPersonalMemories: vi.fn() }));
vi.mock("@/lib/personal-intelligence/skill-registry", () => ({ listSkills: vi.fn() }));
vi.mock("@/lib/personal-intelligence/coding-sandbox", () => ({
  dispatchIsolatedWorktreeProposal: vi.fn(),
  inspectAuthorizedFile: vi.fn(),
  listAuthorizedDirectory: vi.fn(),
}));

import { decideAndResumeOrchestrationRun } from "@/lib/personal-intelligence/orchestrator";

const args = { action: "create_task", title: "Approved CRM task" } as const;
const pending = {
  callIndex: 0,
  specialistId: "business_operations_agent",
  tool: "propose_crm_mutation",
  args,
};
const seal = {
  sealId: "seal-1",
  nonce: "nonce-1",
  keyId: "key-1",
  agentIdentityId: "alaminn-agent",
  specialistId: "business_operations_agent",
  toolName: "propose_crm_mutation",
  trustBoundary: "private_owner",
  argsDigest: "digest",
  budgetScopeKey: "budget",
  receiptId: "receipt-1",
  issuedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  signatureBase64: "signature",
};

function runWith(plannedCalls: Array<Record<string, unknown>>) {
  return {
    id: "run-1",
    userId: "owner-1",
    goalSummary: "Create an approved task",
    selectedSpecialists: JSON.stringify(["business_operations_agent"]),
    status: "awaiting_approval",
    pendingApprovalJson: JSON.stringify(pending),
    safeTimelineJson: "[]",
    checkpointStateJson: JSON.stringify({ plannedCalls, completedCallIndices: [] }),
    citationsJson: "[]",
    tokensUsed: 0,
    maxSteps: 4,
    budgetTokens: 2_000,
  };
}

describe("orchestrator approved resume", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.stop.mockResolvedValue({ halted: false, reason: null, updatedAt: null });
    mocks.consume.mockResolvedValue(undefined);
    mocks.evaluate.mockResolvedValue({
      decision: "ALLOW",
      policyCode: "OWNER_APPROVED_ALLOW",
      rationale: "approved",
      seal,
      receipt: { id: "receipt-1", receiptHash: "hash-1", sequence: 1 },
    });
    mocks.createCommitment.mockResolvedValue({
      id: "commitment-1",
      linkedTaskId: "task-1",
      stage: "confirmed",
    });
    mocks.contactCount.mockResolvedValue(1);
    mocks.inquiryCount.mockResolvedValue(2);
    mocks.projectCount.mockResolvedValue(3);
    mocks.taskCount.mockResolvedValue(4);
    mocks.update.mockImplementation(async (_input: unknown) => ({ id: "run-1" }));
  });

  it("executes the approved tool and persists completion only after success", async () => {
    mocks.findFirst.mockResolvedValue(runWith([{ tool: pending.tool, args: pending.args }]));

    await decideAndResumeOrchestrationRun({ runId: "run-1", actorUserId: "owner-1", decision: "approve" });

    expect(mocks.createCommitment).toHaveBeenCalledWith(expect.objectContaining({
      userId: "owner-1",
      title: "Approved CRM task",
      requiresConfirmation: false,
      syncCrmTask: true,
    }));
    expect(mocks.consume).toHaveBeenCalledOnce();
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "run-1" },
      data: expect.objectContaining({ status: "completed", stepsCompleted: 1 }),
    }));
    const update = mocks.update.mock.calls.at(-1)?.[0] as { data: { safeTimelineJson: string } };
    expect(JSON.parse(update.data.safeTimelineJson)[0]).toMatchObject({ executionStatus: "succeeded" });
  });

  it("persists a failed run when the approved tool throws", async () => {
    mocks.findFirst.mockResolvedValue(runWith([{ tool: pending.tool, args: pending.args }]));
    mocks.createCommitment.mockRejectedValue(new Error("database unavailable"));

    await expect(
      decideAndResumeOrchestrationRun({ runId: "run-1", actorUserId: "owner-1", decision: "approve" }),
    ).rejects.toMatchObject({ code: "APPROVED_TOOL_EXECUTION_FAILED" });

    const update = mocks.update.mock.calls.at(-1)?.[0] as { data: Record<string, unknown> };
    expect(update.data).toMatchObject({ status: "failed", pendingApprovalJson: null });
    const timeline = JSON.parse(String(update.data.safeTimelineJson)) as Array<{ executionStatus: string }>;
    expect(timeline[0]).toMatchObject({ executionStatus: "failed" });
  });

  it("continues the next planned step without duplicating the approved call", async () => {
    const secondArgs = {};
    mocks.findFirst.mockResolvedValue(runWith([
      { tool: pending.tool, args: pending.args },
      { tool: "read_crm_summary", args: secondArgs },
    ]));

    await decideAndResumeOrchestrationRun({ runId: "run-1", actorUserId: "owner-1", decision: "approve" });

    expect(mocks.createCommitment).toHaveBeenCalledOnce();
    expect(mocks.contactCount).toHaveBeenCalledOnce();
    const update = mocks.update.mock.calls.at(-1)?.[0] as { data: { checkpointStateJson: string; status: string } };
    expect(update.data.status).toBe("completed");
    expect(JSON.parse(update.data.checkpointStateJson).completedCallIndices).toEqual([0, 1]);
  });
});
