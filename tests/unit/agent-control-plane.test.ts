import { describe, expect, it, vi } from "vitest";
import {
  AGENT_CATEGORY_IDS,
  AGENT_CATEGORY_REGISTRY,
  SPECIALIST_CATEGORY_MAP,
  authorizeAgentAction,
  authorizeAgentDelegation,
  classifyAgentResource,
  createIndependentVerificationReceipt,
  evaluateAgentActionPolicy,
  evaluateAgentDelegationPolicy,
  executeAuthorizedAgentAction,
  isAgentToolImplemented,
  verifyIndependentVerificationReceipt,
  type AgentActionContext,
} from "@/lib/agent/control-plane";

const researchContext: AgentActionContext = {
  actorId: "owner-1",
  actorCategory: "research",
  tool: "web_instant_search",
  trustBoundary: "private_owner",
  args: { query: "education" },
  permissions: ["ai_tasks.create"],
};

const protectedCodingContext: AgentActionContext = {
  actorId: "coding-1",
  actorCategory: "coding",
  tool: "apply_worktree_patch",
  trustBoundary: "private_owner",
  args: { files: [{ path: "src/lib/agent/runtime.ts" }] },
  permissions: ["ai_tasks.create"],
  isolatedWorkspace: true,
  ownerApprovedBy: "owner-1",
  independentReviewer: { id: "verifier-1", category: "independent_verification" },
};

describe("agent control-plane contracts", () => {
  it("keeps one canonical identity while covering the requested categories and existing specialists", () => {
    expect(AGENT_CATEGORY_IDS).toHaveLength(20);
    expect(Object.keys(AGENT_CATEGORY_REGISTRY)).toHaveLength(20);
    expect(Object.keys(SPECIALIST_CATEGORY_MAP)).toHaveLength(13);
    expect(isAgentToolImplemented("research", "web_instant_search")).toBe(true);
    expect(isAgentToolImplemented("browser", "browser_navigate")).toBe(false);
  });

  it("authorizes only the existing research executor and fails closed for missing permission or public tools", () => {
    expect(authorizeAgentAction(researchContext)).toMatchObject({ allowed: true, code: "POLICY_ALLOW" });
    expect(authorizeAgentAction({ ...researchContext, permissions: [] })).toMatchObject({ allowed: false, code: "PERMISSION_REQUIRED" });
    expect(authorizeAgentAction({ ...researchContext, trustBoundary: "public_visitor" })).toMatchObject({ allowed: false, code: "PUBLIC_TOOL_FORBIDDEN" });
    expect(authorizeAgentAction({ ...researchContext, emergencyStop: true })).toMatchObject({ allowed: false, code: "EMERGENCY_STOP_ACTIVE" });
    expect(authorizeAgentAction({ ...researchContext, actorCategory: "__proto__" as never })).toMatchObject({ allowed: false, code: "UNKNOWN_AGENT_CATEGORY" });
    expect(authorizeAgentAction({ ...researchContext, trustBoundary: "unknown" as never })).toMatchObject({ allowed: false, code: "UNKNOWN_TRUST_BOUNDARY" });
  });

  it("does not turn a registry entry into an executable browser or deployment capability", () => {
    const decision = authorizeAgentAction({
      actorId: "owner-1",
      actorCategory: "browser",
      tool: "fetch_approved_https_page",
      trustBoundary: "private_owner",
      permissions: ["ai_tasks.create"],
    });
    expect(decision).toMatchObject({ allowed: false, code: "CAPABILITY_NOT_IMPLEMENTED" });
  });

  it("classifies protected paths from tool data and fails closed on unknown paths", () => {
    expect(classifyAgentResource("apply_worktree_patch", { files: [{ path: "src/lib/agent/runtime.ts" }] })).toBe("agent_implementation");
    expect(classifyAgentResource("apply_worktree_patch", { path: "src/lib/rbac.ts" })).toBe("authentication_authorization");
    expect(classifyAgentResource("apply_worktree_patch", { path: "prisma/schema.prisma" })).toBe("production_infrastructure");
    expect(classifyAgentResource("apply_worktree_patch", { path: "docs/agent-platform/DECISION-LOG.md" })).toBe("owner_policy");
    expect(classifyAgentResource("apply_worktree_patch", { path: "src/components/Button.tsx" })).toBe("application_code");
    expect(classifyAgentResource("apply_worktree_patch", { path: "unknown/file.txt" })).toBe("agent_implementation");
    expect(classifyAgentResource("apply_worktree_patch", { path: "src/components/../../lib/agent/runtime.ts" })).toBe("agent_implementation");
    expect(classifyAgentResource("apply_worktree_patch", { files: [{ path: "src/components/Button.tsx" }, { metadata: { path: "src/lib/agent/runtime.ts" } }] })).toBe("agent_implementation");
    expect(classifyAgentResource("apply_worktree_patch", { files: [...Array.from({ length: 24 }, () => ({ path: "src/components/Button.tsx" })), { path: "src/lib/agent/runtime.ts" }] })).toBe("agent_implementation");
    expect(classifyAgentResource("apply_worktree_patch", { path: "x".repeat(501) })).toBe("agent_implementation");
    expect(classifyAgentResource("web_instant_search", { query: "education/research" })).toBe("public_research");
    expect(classifyAgentResource("web_instant_search", { path: "src/lib/rbac.ts" })).toBe("authentication_authorization");
    expect(evaluateAgentActionPolicy({ ...researchContext, args: { query: "education", path: "src/lib/rbac.ts" } })).toMatchObject({ allowed: false, code: "PUBLIC_RESEARCH_ARGUMENTS_INVALID" });
  });

  it("rejects self-approval, missing independent review, and self-review for protected changes", () => {
    expect(evaluateAgentActionPolicy({ ...protectedCodingContext, ownerApprovedBy: "coding-1" })).toMatchObject({ code: "SELF_APPROVAL_FORBIDDEN" });
    expect(evaluateAgentActionPolicy({ ...protectedCodingContext, ownerApprovedBy: null })).toMatchObject({ code: "OWNER_APPROVAL_REQUIRED", requiresOwnerApproval: true });
    expect(evaluateAgentActionPolicy({ ...protectedCodingContext, independentReviewer: null })).toMatchObject({ code: "INDEPENDENT_REVIEW_REQUIRED" });
    expect(evaluateAgentActionPolicy({ ...protectedCodingContext, independentReviewer: { id: "reviewer-1", category: "coding" } })).toMatchObject({ code: "INDEPENDENT_REVIEW_REQUIRED" });
    expect(evaluateAgentActionPolicy({ ...protectedCodingContext, independentReviewer: { id: "coding-1", category: "independent_verification" } })).toMatchObject({ code: "SELF_REVIEW_FORBIDDEN" });
    expect(evaluateAgentActionPolicy(protectedCodingContext)).toMatchObject({ allowed: true });
    expect(authorizeAgentAction(protectedCodingContext)).toMatchObject({ allowed: false, code: "CAPABILITY_NOT_IMPLEMENTED" });
  });

  it("does not let proposal contracts bypass their approval requirements", () => {
    const context: AgentActionContext = {
      ...protectedCodingContext,
      tool: "propose_worktree_patch",
      args: { path: "src/components/Button.tsx" },
      ownerApprovedBy: null,
      independentReviewer: null,
      isolatedWorkspace: true,
    };
    expect(evaluateAgentActionPolicy(context)).toMatchObject({ allowed: false, code: "OWNER_APPROVAL_REQUIRED", requiresOwnerApproval: true });
    expect(authorizeAgentAction(context).allowed).toBe(false);
    expect(authorizeAgentAction({ ...context, ownerApprovedBy: "owner-1" }).allowed).toBe(false);
  });

  it("requires an isolated workspace for ordinary application-code changes", () => {
    const context: AgentActionContext = {
      ...protectedCodingContext,
      args: { path: "src/components/Button.tsx" },
      ownerApprovedBy: "owner-1",
      independentReviewer: null,
      isolatedWorkspace: false,
    };
    expect(evaluateAgentActionPolicy(context)).toMatchObject({ code: "ISOLATED_WORKSPACE_REQUIRED" });
    expect(evaluateAgentActionPolicy({ ...context, isolatedWorkspace: true })).toMatchObject({ allowed: true, resourceClass: "application_code" });
  });

  it("prevents self-delegation and delegation privilege escalation", () => {
    expect(evaluateAgentDelegationPolicy({ sourceCategory: "chief_orchestrator", targetCategory: "chief_orchestrator", tool: "track_task" })).toMatchObject({ code: "SELF_DELEGATION_FORBIDDEN" });
    expect(evaluateAgentDelegationPolicy({ sourceCategory: "chief_orchestrator", targetCategory: "incident_response", tool: "quarantine_agent", sourcePermissions: ["ai_tasks.create", "security_settings.update"], permissions: ["security_settings.update"] })).toMatchObject({ code: "DELEGATION_FORBIDDEN" });
    expect(evaluateAgentDelegationPolicy({ sourceCategory: "chief_orchestrator", targetCategory: "research", tool: "web_instant_search", sourcePermissions: ["ai_tasks.create"], permissions: ["ai_tasks.create", "security_settings.view"] })).toMatchObject({ code: "DELEGATION_ESCALATION_FORBIDDEN" });
    expect(evaluateAgentDelegationPolicy({ sourceCategory: "chief_orchestrator", targetCategory: "code_review", tool: "review_diff", sourcePermissions: ["ai_tasks.create"], permissions: ["ai_tasks.view"] })).toMatchObject({ code: "DELEGATION_ESCALATION_FORBIDDEN" });
    expect(evaluateAgentDelegationPolicy({ sourceCategory: "chief_orchestrator", targetCategory: "research", tool: "web_instant_search", permissions: ["ai_tasks.create"] })).toMatchObject({ code: "SOURCE_PERMISSION_REQUIRED" });
    expect(authorizeAgentDelegation({ sourceCategory: "chief_orchestrator", targetCategory: "research", tool: "web_instant_search", sourcePermissions: ["ai_tasks.create"], permissions: ["ai_tasks.create"] })).toMatchObject({ allowed: true });
  });
});

describe("authorized agent execution boundaries", () => {
  it("denies unsupported execution without calling the function and audits the denial", async () => {
    const execute = vi.fn();
    const audit = vi.fn();
    const result = await executeAuthorizedAgentAction({
      context: { actorId: "owner-1", actorCategory: "browser", tool: "fetch_approved_https_page", trustBoundary: "private_owner", permissions: ["ai_tasks.create"] },
      execute,
      audit,
    });
    expect(result).toMatchObject({ allowed: false, decision: { code: "CAPABILITY_NOT_IMPLEMENTED" } });
    expect(execute).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ outcome: "denied", code: "CAPABILITY_NOT_IMPLEMENTED" }));
  });

  it("rejects unexpected research arguments before invoking the callback", async () => {
    const execute = vi.fn();
    const audit = vi.fn();
    const result = await executeAuthorizedAgentAction({
      context: { ...researchContext, args: { query: "education", command: "not-allowed" } },
      execute,
      audit,
    });
    expect(result).toMatchObject({ allowed: false, decision: { code: "INVALID_TOOL_ARGUMENTS" } });
    expect(execute).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ outcome: "denied", code: "INVALID_TOOL_ARGUMENTS" }));
  });

  it("does not execute when the audit sink fails", async () => {
    const execute = vi.fn();
    const audit = vi.fn().mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(executeAuthorizedAgentAction({ context: researchContext, execute, audit })).rejects.toMatchObject({ code: "AUDIT_UNAVAILABLE" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("audits successful execution and enforces the result bound", async () => {
    const audit = vi.fn();
    const result = await executeAuthorizedAgentAction({ context: researchContext, execute: async () => ({ ok: true }), audit });
    expect(result).toEqual({ allowed: true, result: { ok: true } });
    expect(audit.mock.calls.map(([event]) => event.outcome)).toEqual(["started", "succeeded"]);
    await expect(executeAuthorizedAgentAction({ context: researchContext, execute: async () => ({ text: "x".repeat(100) }), maxResultBytes: 20, audit: vi.fn() })).rejects.toMatchObject({ code: "AGENT_RESULT_TOO_LARGE" });
    await expect(executeAuthorizedAgentAction({ context: researchContext, execute: async () => ({ text: "x".repeat(70_000) }), maxResultBytes: 65_536, audit: vi.fn() })).rejects.toMatchObject({ code: "AGENT_RESULT_TOO_LARGE" });
  });

  it("rejects non-finite execution limits without starting execution", async () => {
    const invalidLimits: Array<{ maxResultBytes?: number; maxDurationMs?: number }> = [
      { maxResultBytes: Number.NaN },
      { maxResultBytes: Number.POSITIVE_INFINITY },
      { maxDurationMs: Number.NaN },
      { maxDurationMs: Number.NEGATIVE_INFINITY },
    ];
    for (const limits of invalidLimits) {
      const execute = vi.fn();
      const audit = vi.fn();
      await expect(executeAuthorizedAgentAction({ context: researchContext, execute, audit, ...limits })).rejects.toMatchObject({ code: "AGENT_LIMIT_INVALID" });
      expect(execute).not.toHaveBeenCalled();
      expect(audit).toHaveBeenCalledTimes(1);
      expect(audit).toHaveBeenCalledWith(expect.objectContaining({ outcome: "denied", code: "AGENT_LIMIT_INVALID" }));
    }
  });

  it("aborts a timed-out cooperative execution and propagates caller cancellation", async () => {
    let executionSignal: AbortSignal | undefined;
    const execute = vi.fn((signal: AbortSignal) => {
      executionSignal = signal;
      return new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
    });
    await expect(executeAuthorizedAgentAction({ context: researchContext, execute, maxDurationMs: 10, audit: vi.fn() })).rejects.toMatchObject({ code: "AGENT_EXECUTION_TIMEOUT" });
    expect(executionSignal?.aborted).toBe(true);

    const controller = new AbortController();
    let cancelledSignal: AbortSignal | undefined;
    const pending = executeAuthorizedAgentAction({
      context: researchContext,
      signal: controller.signal,
      execute: (signal) => {
        cancelledSignal = signal;
        return new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
      },
      audit: vi.fn(),
    });
    await vi.waitFor(() => expect(cancelledSignal).toBeDefined());
    controller.abort(new Error("test cancellation"));
    await expect(pending).rejects.toThrow("test cancellation");
    expect(cancelledSignal?.aborted).toBe(true);

    const preCancelled = new AbortController();
    preCancelled.abort(new Error("already cancelled"));
    const executeAfterCancellation = vi.fn();
    await expect(executeAuthorizedAgentAction({
      context: researchContext,
      signal: preCancelled.signal,
      execute: executeAfterCancellation,
      audit: vi.fn(),
    })).rejects.toThrow("already cancelled");
    expect(executeAfterCancellation).not.toHaveBeenCalled();
  });
});

describe("independent verification receipts", () => {
  const evidence = {
    testsPassed: true,
    securityReviewPassed: true,
    diffSha256: "a".repeat(64),
    testReportSha256: "b".repeat(64),
    securityReviewSha256: "c".repeat(64),
  };

  it("creates and verifies a receipt without allowing self-verification", () => {
    const receipt = createIndependentVerificationReceipt({ implementationAgentId: "coding-1", verifierAgentId: "verifier-1", verifierCategory: "independent_verification", evidence });
    expect(verifyIndependentVerificationReceipt(receipt)).toBe(true);
    expect(verifyIndependentVerificationReceipt({ ...receipt, evidence: { ...evidence, diffSha256: "d".repeat(64) } })).toBe(false);
    expect(() => createIndependentVerificationReceipt({ implementationAgentId: "same", verifierAgentId: "same", verifierCategory: "independent_verification", evidence })).toThrow("different verifier");
    expect(() => createIndependentVerificationReceipt({ implementationAgentId: "coding-1", verifierAgentId: "verifier-1", verifierCategory: "coding", evidence })).toThrow("independent_verification");
  });
});
