import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], {
    encoding: "utf8",
  }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  process.env.TRUST_PROXY = "true";
  return { isolatedDbPath: file };
});

vi.mock("@/lib/ai/free-router", () => ({
  runFreeAiRouter: vi.fn(async () => ({
    content: "Drafted output from the test provider.",
    providerUsed: "unorouter",
    providerName: "Test provider",
    modelUsed: "test-model",
    tierUsed: "fast",
    cached: false,
    latencyMs: 7,
    fallbackTrail: [],
    toolTraces: [],
    generatedImages: [],
  })),
}));
vi.mock("@/lib/email", () => ({ sendTransactional: vi.fn(async () => null) }));

import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { AUTH_COOKIE, createToken } from "@/lib/auth/jwt";
import { runFreeAiRouter } from "@/lib/ai/free-router";
import { cancelWorkflowJobForTaskState, processAgentWorkflowQueue } from "@/lib/agent/workflow-queue";
import { GET as runWorkflowCron } from "@/app/api/cron/agent-workflows/route";
import { POST as createWorkflow } from "@/app/api/v1/admin/ai-chat/workflows/route";
import { POST as createAdminAiTask } from "@/app/api/v1/admin/ai-tasks/route";
import { POST as createQuickAiTask } from "@/app/api/v1/ai/tasks/route";
import { POST as createHigherStudyProposal } from "@/app/api/v1/higher-study/proposal/route";
import { POST as createSopDraft } from "@/app/api/v1/higher-study/sop/route";
import { DELETE as deleteConversation } from "@/app/api/v1/admin/ai-chat/conversations/[id]/route";
import { POST as decideApproval } from "@/app/api/v1/admin/approvals/route";
import { DELETE as deleteApproval } from "@/app/api/v1/admin/approvals/[id]/route";
import { POST as legacyDecision } from "@/app/api/v1/ai/approvals/route";
import { POST as proposalDecision } from "@/app/api/v1/higher-study/proposal/review/[id]/route";
import { POST as rerunAiTask, PUT as updateAiTask, DELETE as deleteAiTask } from "@/app/api/v1/admin/ai-tasks/[id]/route";

describe("canonical Agent workflows and exact approval decisions", () => {
  const userIds: string[] = [];
  const taskIds: string[] = [];
  const conversationIds: string[] = [];

  afterAll(async () => {
    await db.aiApproval.deleteMany({ where: { taskId: { in: taskIds } } });
    await db.agentWorkflowJob.deleteMany({ where: { taskId: { in: taskIds } } });
    await db.aiTask.deleteMany({ where: { id: { in: taskIds } } });
    await db.aiChatConversation.deleteMany({ where: { id: { in: conversationIds } } });
    await db.adminSession.deleteMany({ where: { userId: { in: userIds } } });
    await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  it("creates a user-owned canonical workflow that always waits for human review, then permits one authorized exact decision", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const ownerId = `workflow-owner-${suffix}`;
    const otherOwnerId = `workflow-other-${suffix}`;
    const reviewerId = `workflow-reviewer-${suffix}`;
    const viewerId = `workflow-viewer-${suffix}`;
    userIds.push(ownerId, otherOwnerId, reviewerId, viewerId);

    const accounts = [
      [ownerId, "OWNER"],
      [otherOwnerId, "OWNER"],
      [reviewerId, "AI_REVIEWER"],
      [viewerId, "VIEWER"],
    ] as const;
    for (const [id, role] of accounts) {
      await db.user.create({ data: { id, email: `${id}@example.invalid`, name: id, role } });
      await db.adminSession.create({ data: { id: `session-${id}`, userId: id, expiresAt: new Date(Date.now() + 60 * 60_000) } });
    }
    const cookieFor = async (id: string, role: string) => {
      const token = await createToken(id, role, { sessionId: `session-${id}`, email: `${id}@example.invalid`, name: id });
      return `${AUTH_COOKIE}=${token}`;
    };
    const ownerCookie = await cookieFor(ownerId, "OWNER");
    const otherCookie = await cookieFor(otherOwnerId, "OWNER");
    const reviewerCookie = await cookieFor(reviewerId, "AI_REVIEWER");
    const viewerCookie = await cookieFor(viewerId, "VIEWER");
    const jsonRequest = (url: string, cookie: string, body: unknown, method = "POST") => new NextRequest(url, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    await db.agentIdentity.create({ data: { id: "alaminn-agent", slug: "alaminn", displayName: "ALAMINN Agent" } });
    const conversation = await db.aiChatConversation.create({
      data: { userId: ownerId, title: "Workflow chat", provider: "auto", capability: "maya", agentIdentityId: "alaminn-agent" },
    });
    conversationIds.push(conversation.id);

    const crossOwner = await createWorkflow(jsonRequest("http://localhost/api/v1/admin/ai-chat/workflows", otherCookie, {
      conversationId: conversation.id,
      workflow: "executive-linkedin-post",
      objective: "Draft update",
      prompt: "Use only this supplied brief.",
    }));
    expect(crossOwner.status).toBe(404);

    const clientCannotDisableApproval = await createWorkflow(jsonRequest("http://localhost/api/v1/admin/ai-chat/workflows", ownerCookie, {
      conversationId: conversation.id,
      workflow: "executive-linkedin-post",
      objective: "Draft update",
      prompt: "Use only this supplied brief.",
      approvalRequired: false,
    }));
    expect(clientCannotDisableApproval.status).toBe(400);

    const created = await createWorkflow(jsonRequest("http://localhost/api/v1/admin/ai-chat/workflows", ownerCookie, {
      conversationId: conversation.id,
      workflow: "executive-linkedin-post",
      objective: "Draft the supplied operations update",
      prompt: "Write a concise draft from these user-provided facts. Do not invent metrics or send it.",
      provider: "groq",
      model: "test-model",
    }));
    expect(created.status).toBe(202);
    const createdBody = await created.json();
    expect(createdBody.data.task).toMatchObject({
      workflow: "executive-linkedin-post",
      status: "queued",
      approvalRequired: true,
      capability: "maya",
      result: null,
    });
    const taskId = createdBody.data.task.id as string;
    const jobId = createdBody.data.jobId as string;
    taskIds.push(taskId);
    expect(await db.agentWorkflowJob.findUnique({ where: { id: jobId } })).toMatchObject({
      taskId,
      status: "queued",
      requestedProvider: "groq",
      requestedModel: "test-model",
      attempts: 0,
    });
    expect(runFreeAiRouter).not.toHaveBeenCalled();

    const priorCronSecret = process.env.CRON_SECRET;
    const cronSecret = "test-cron-secret-with-sufficient-entropy";
    process.env.CRON_SECRET = cronSecret;
    try {
      const unauthorizedWorker = await runWorkflowCron(new NextRequest("http://localhost/api/cron/agent-workflows", {
        headers: { "x-cron-secret": "wrong-secret" },
      }));
      expect(unauthorizedWorker.status).toBe(401);
      expect(await db.agentWorkflowJob.findUnique({ where: { id: jobId } })).toMatchObject({ status: "queued" });

      const queueRunResponse = await runWorkflowCron(new NextRequest("http://localhost/api/cron/agent-workflows", {
        headers: { "x-cron-secret": cronSecret },
      }));
      expect(queueRunResponse.status).toBe(200);
      expect((await queueRunResponse.json()).data).toMatchObject({ claimed: 1, completed: 1, failed: 0, lostLease: 0 });
    } finally {
      if (priorCronSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = priorCronSecret;
    }
    expect(runFreeAiRouter).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runFreeAiRouter).mock.calls[0][0]).toMatchObject({
      preferredProvider: "groq",
      preferredModel: "test-model",
    });
    const task = await db.aiTask.findUnique({ where: { id: taskId } });
    expect(task).toMatchObject({
      requesterId: ownerId,
      agentIdentityId: "alaminn-agent",
      capability: "maya",
      conversationId: conversation.id,
      approvalRequired: true,
      status: "awaiting-approval",
    });
    expect(task?.result).toContain("Drafted output from the test provider.");
    const deleteConversationWithWorkflow = await deleteConversation(new NextRequest(`http://localhost/api/v1/admin/ai-chat/conversations/${conversation.id}`, {
      method: "DELETE",
      headers: { cookie: ownerCookie },
    }), { params: Promise.resolve({ id: conversation.id }) });
    expect(deleteConversationWithWorkflow.status).toBe(409);
    expect(await db.aiChatConversation.findUnique({ where: { id: conversation.id } })).not.toBeNull();

    const wrongCapability = await createWorkflow(jsonRequest("http://localhost/api/v1/admin/ai-chat/workflows", ownerCookie, {
      conversationId: conversation.id,
      workflow: "ielts-lesson",
      objective: "Test capability gate",
      prompt: "No outside sources needed.",
    }));
    expect(wrongCapability.status).toBe(403);

    const selfApproval = await decideApproval(jsonRequest("http://localhost/api/v1/admin/approvals", ownerCookie, {
      taskId,
      decision: "approved",
    }));
    expect(selfApproval.status).toBe(403);
    expect((await selfApproval.json()).errors).toContain("self_approval_denied");
    expect(await db.aiTask.findUnique({ where: { id: taskId } })).toMatchObject({ status: "awaiting-approval" });
    expect(await db.aiApproval.count({ where: { taskId } })).toBe(0);

    const unauthorizedDecision = await decideApproval(jsonRequest("http://localhost/api/v1/admin/approvals", viewerCookie, {
      taskId,
      decision: "approved",
    }));
    expect(unauthorizedDecision.status).toBe(403);
    expect(await db.aiApproval.count({ where: { taskId } })).toBe(0);

    const alteredPendingTask = await updateAiTask(jsonRequest(`http://localhost/api/v1/admin/ai-tasks/${taskId}`, ownerCookie, {
      result: "Changed after generation",
    }, "PUT"), { params: Promise.resolve({ id: taskId }) });
    expect(alteredPendingTask.status).toBe(409);
    const rerunPendingTask = await rerunAiTask(jsonRequest(`http://localhost/api/v1/admin/ai-tasks/${taskId}`, ownerCookie, { forceRerun: true }), { params: Promise.resolve({ id: taskId }) });
    expect(rerunPendingTask.status).toBe(409);
    const deletePendingTask = await deleteAiTask(new NextRequest(`http://localhost/api/v1/admin/ai-tasks/${taskId}`, {
      method: "DELETE",
      headers: { cookie: ownerCookie },
    }), { params: Promise.resolve({ id: taskId }) });
    expect(deletePendingTask.status).toBe(409);
    expect((await db.aiTask.findUnique({ where: { id: taskId } }))?.result).toContain("Drafted output from the test provider.");

    const decision = await decideApproval(jsonRequest("http://localhost/api/v1/admin/approvals", reviewerCookie, {
      taskId,
      decision: "approved",
      note: "Reviewed exact saved draft.",
    }));
    expect(decision.status).toBe(201);
    const decisionBody = await decision.json();
    const approvalId = decisionBody.data.id as string;
    expect(await db.aiTask.findUnique({ where: { id: taskId } })).toMatchObject({ status: "approved", reviewerId });

    const repeatedDecision = await decideApproval(jsonRequest("http://localhost/api/v1/admin/approvals", reviewerCookie, {
      taskId,
      decision: "rejected",
    }));
    expect(repeatedDecision.status).toBe(409);
    expect(await db.aiApproval.count({ where: { taskId } })).toBe(1);

    const deleteDecisionRecord = await deleteApproval(new NextRequest(`http://localhost/api/v1/admin/approvals/${approvalId}`, {
      method: "DELETE",
      headers: { cookie: reviewerCookie },
    }), { params: Promise.resolve({ id: approvalId }) });
    expect(deleteDecisionRecord.status).toBe(409);

    const alternateApiTask = await db.aiTask.create({
      data: {
        requesterId: ownerId,
        workflow: "executive-summary",
        objective: "Alternate approval API test",
        prompt: "A saved canonical draft for the legacy decision route.",
        approvalRequired: true,
        status: "awaiting-approval",
        agentIdentityId: "alaminn-agent",
        capability: "general",
        conversationId: conversation.id,
      },
    });
    taskIds.push(alternateApiTask.id);
    const legacySelfApproval = await legacyDecision(jsonRequest("http://localhost/api/v1/ai/approvals", ownerCookie, {
      taskId: alternateApiTask.id,
      action: "approved",
    }));
    expect(legacySelfApproval.status).toBe(403);
    expect(await db.aiApproval.count({ where: { taskId: alternateApiTask.id } })).toBe(0);
    const legacyApproved = await legacyDecision(jsonRequest("http://localhost/api/v1/ai/approvals", reviewerCookie, {
      taskId: alternateApiTask.id,
      action: "rejected",
      note: "Reviewed through the compatibility route.",
    }));
    expect(legacyApproved.status).toBe(200);
    expect(await db.aiTask.findUnique({ where: { id: alternateApiTask.id } })).toMatchObject({ status: "rejected", reviewerId });
    const legacyReplay = await decideApproval(jsonRequest("http://localhost/api/v1/admin/approvals", reviewerCookie, {
      taskId: alternateApiTask.id,
      decision: "approved",
    }));
    expect(legacyReplay.status).toBe(409);
    expect(await db.aiApproval.count({ where: { taskId: alternateApiTask.id } })).toBe(1);

    const proposalTask = await db.aiTask.create({
      data: {
        requesterId: ownerId,
        workflow: "sop-draft",
        objective: "SOP review route test",
        prompt: "A saved canonical SOP draft.",
        approvalRequired: true,
        status: "awaiting-approval",
        agentIdentityId: "alaminn-agent",
        capability: "jara",
        conversationId: conversation.id,
      },
    });
    taskIds.push(proposalTask.id);
    const proposalSelfApproval = await proposalDecision(jsonRequest(`http://localhost/api/v1/higher-study/proposal/review/${proposalTask.id}`, ownerCookie, {
      decision: "approved",
    }), { params: Promise.resolve({ id: proposalTask.id }) });
    expect(proposalSelfApproval.status).toBe(403);
    expect(await db.aiApproval.count({ where: { taskId: proposalTask.id } })).toBe(0);
    const proposalRevision = await proposalDecision(jsonRequest(`http://localhost/api/v1/higher-study/proposal/review/${proposalTask.id}`, reviewerCookie, {
      decision: "revision",
      note: "Please create a new revision as a separate workflow draft.",
    }), { params: Promise.resolve({ id: proposalTask.id }) });
    expect(proposalRevision.status).toBe(200);
    expect(await db.aiTask.findUnique({ where: { id: proposalTask.id } })).toMatchObject({ status: "revision-requested", reviewerId });
    expect(await db.aiApproval.count({ where: { taskId: proposalTask.id } })).toBe(1);
    const revisionMutation = await updateAiTask(jsonRequest(`http://localhost/api/v1/admin/ai-tasks/${proposalTask.id}`, ownerCookie, {
      prompt: "Try to alter the exact draft after review.",
    }, "PUT"), { params: Promise.resolve({ id: proposalTask.id }) });
    expect(revisionMutation.status).toBe(409);
    const revisionRerun = await rerunAiTask(jsonRequest(`http://localhost/api/v1/admin/ai-tasks/${proposalTask.id}`, ownerCookie, { forceRerun: true }), { params: Promise.resolve({ id: proposalTask.id }) });
    expect(revisionRerun.status).toBe(409);
    const revisionDelete = await deleteAiTask(new NextRequest(`http://localhost/api/v1/admin/ai-tasks/${proposalTask.id}`, {
      method: "DELETE",
      headers: { cookie: ownerCookie },
    }), { params: Promise.resolve({ id: proposalTask.id }) });
    expect(revisionDelete.status).toBe(409);
    const proposalReplay = await legacyDecision(jsonRequest("http://localhost/api/v1/ai/approvals", reviewerCookie, {
      taskId: proposalTask.id,
      decision: "approved",
    }));
    expect(proposalReplay.status).toBe(409);

    const directApproveOfDraft = await db.aiTask.create({
      data: {
        requesterId: ownerId,
        workflow: "executive-summary",
        objective: "Not ready",
        prompt: "No generated output.",
        approvalRequired: true,
        status: "draft",
        agentIdentityId: "alaminn-agent",
        capability: "general",
      },
    });
    taskIds.push(directApproveOfDraft.id);
    const directPendingTransition = await updateAiTask(jsonRequest(`http://localhost/api/v1/admin/ai-tasks/${directApproveOfDraft.id}`, ownerCookie, {
      status: "awaiting-approval",
    }, "PUT"), { params: Promise.resolve({ id: directApproveOfDraft.id }) });
    expect(directPendingTransition.status).toBe(409);
    const directApprovalTransition = await updateAiTask(jsonRequest(`http://localhost/api/v1/admin/ai-tasks/${directApproveOfDraft.id}`, reviewerCookie, {
      status: "approved",
    }, "PUT"), { params: Promise.resolve({ id: directApproveOfDraft.id }) });
    expect(directApprovalTransition.status).toBe(409);
    expect((await db.aiTask.findUnique({ where: { id: directApproveOfDraft.id } }))?.status).toBe("draft");
    const invalidDecision = await decideApproval(jsonRequest("http://localhost/api/v1/admin/approvals", reviewerCookie, {
      taskId: directApproveOfDraft.id,
      decision: "approved",
    }));
    expect(invalidDecision.status).toBe(409);
    expect(await db.aiApproval.count({ where: { taskId: directApproveOfDraft.id } })).toBe(0);
  });

  it("reclaims expired pre-generation leases but never retries after a provider outcome becomes ambiguous", async () => {
    vi.mocked(runFreeAiRouter).mockClear();
    const suffix = randomUUID().replaceAll("-", "");
    const requesterId = `queue-owner-${suffix}`;
    userIds.push(requesterId);
    await db.user.create({ data: { id: requesterId, email: `${requesterId}@example.invalid`, name: requesterId, role: "OWNER" } });
    await db.agentIdentity.upsert({
      where: { id: "alaminn-agent" },
      create: { id: "alaminn-agent", slug: "alaminn", displayName: "ALAMINN Agent" },
      update: {},
    });

    const beforeProviderTask = await db.aiTask.create({
      data: {
        requesterId,
        workflow: "executive-linkedin-post",
        objective: "Recover a pre-provider workflow",
        prompt: "Use only this test brief.",
        approvalRequired: true,
        status: "queued",
        agentIdentityId: "alaminn-agent",
        capability: "maya",
      },
    });
    taskIds.push(beforeProviderTask.id);
    const staleQueueJobId = `stale-before-${suffix}`;
    await db.agentWorkflowJob.create({
      data: {
        id: staleQueueJobId,
        taskId: beforeProviderTask.id,
        status: "running",
        attempts: 1,
        maxAttempts: 3,
        requestedProvider: "auto",
        leaseToken: `old-lease-${suffix}`,
        leaseUntil: new Date(Date.now() - 60_000),
        providerStartedAt: null,
      },
    });

    const recovered = await processAgentWorkflowQueue({ limit: 1 });
    expect(recovered).toMatchObject({
      claimed: 1,
      completed: 1,
      failed: 0,
      recovery: { requeuedBeforeGeneration: 1, failedUnknownOutcome: 0, failedBeforeGeneration: 0 },
    });
    expect(await db.agentWorkflowJob.findUnique({ where: { id: staleQueueJobId } })).toMatchObject({ status: "completed", attempts: 2 });
    expect(await db.aiTask.findUnique({ where: { id: beforeProviderTask.id } })).toMatchObject({ status: "awaiting-approval" });
    expect(runFreeAiRouter).toHaveBeenCalledTimes(1);

    const ambiguousTask = await db.aiTask.create({
      data: {
        requesterId,
        workflow: "executive-linkedin-post",
        objective: "Do not repeat ambiguous provider use",
        prompt: "This task was interrupted after generation started.",
        approvalRequired: true,
        status: "processing",
        agentIdentityId: "alaminn-agent",
        capability: "maya",
      },
    });
    taskIds.push(ambiguousTask.id);
    const ambiguousJobId = `stale-after-${suffix}`;
    await db.agentWorkflowJob.create({
      data: {
        id: ambiguousJobId,
        taskId: ambiguousTask.id,
        status: "running",
        attempts: 1,
        maxAttempts: 3,
        requestedProvider: "auto",
        leaseToken: `old-provider-lease-${suffix}`,
        leaseUntil: new Date(Date.now() - 60_000),
        providerStartedAt: new Date(Date.now() - 90_000),
      },
    });

    vi.mocked(runFreeAiRouter).mockClear();
    const reconciled = await processAgentWorkflowQueue({ limit: 1 });
    expect(reconciled).toMatchObject({
      claimed: 0,
      recovery: { requeuedBeforeGeneration: 0, failedUnknownOutcome: 1, failedBeforeGeneration: 0 },
    });
    expect(runFreeAiRouter).not.toHaveBeenCalled();
    expect(await db.agentWorkflowJob.findUnique({ where: { id: ambiguousJobId } })).toMatchObject({ status: "failed", errorCode: "provider_outcome_unknown" });
    expect(await db.aiTask.findUnique({ where: { id: ambiguousTask.id } })).toMatchObject({ status: "failed" });
    expect((await db.aiTask.findUnique({ where: { id: ambiguousTask.id } }))?.result).toMatch(/provider outcome is unknown/i);
  });

  it("rejects AI task fields that cannot fit their columns before anything is written", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const ownerId = `task-input-owner-${suffix}`;
    const sessionId = `session-${ownerId}`;
    userIds.push(ownerId);
    await db.user.create({ data: { id: ownerId, email: `${ownerId}@example.invalid`, name: ownerId, role: "OWNER" } });
    await db.adminSession.create({ data: { id: sessionId, userId: ownerId, expiresAt: new Date(Date.now() + 60 * 60_000) } });
    const cookie = `${AUTH_COOKIE}=${await createToken(ownerId, "OWNER", { sessionId, email: `${ownerId}@example.invalid`, name: ownerId })}`;
    const jsonRequest = (url: string, body: unknown, method = "POST") => new NextRequest(url, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const taskCountBefore = await db.aiTask.count();
    const longObjective = "o".repeat(501);
    const valid = { workflow: "executive-summary", objective: "Queue the operations summary", prompt: "Use the supplied test brief only." };

    const rejected: Array<[string, unknown, string[]]> = [
      ["admin objective over 500 characters", { ...valid, objective: longObjective }, ["objective_too_long"]],
      ["admin prompt over 16,000 characters", { ...valid, prompt: "p".repeat(16_001) }, ["prompt_too_long"]],
      ["admin workflow outside the catalog", { ...valid, workflow: "not-a-workflow" }, ["workflow_invalid"]],
      ["admin missing prompt", { workflow: valid.workflow, objective: valid.objective }, ["prompt_required"]],
      ["admin unparsable deadline", { ...valid, deadline: "not-a-date" }, ["deadline_invalid"]],
      ["admin mistyped objective", { ...valid, objective: 42 }, ["objective_invalid"]],
    ];
    for (const [label, body, errors] of rejected) {
      const response = await createAdminAiTask(jsonRequest("http://localhost/api/v1/admin/ai-tasks", body));
      expect(response.status, label).toBe(422);
      expect((await response.json()).errors, label).toEqual(errors);
    }

    const quickRejected: Array<[string, unknown, string[]]> = [
      ["quick objective over 500 characters", { workflow: "content-draft", objective: longObjective }, ["objective_too_long"]],
      ["quick workflow outside the catalog", { workflow: "not-a-workflow", objective: valid.objective }, ["workflow_invalid"]],
      ["quick empty objective", { workflow: "content-draft", objective: "   " }, ["objective_required"]],
    ];
    for (const [label, body, errors] of quickRejected) {
      const response = await createQuickAiTask(jsonRequest("http://localhost/api/v1/ai/tasks", body));
      expect(response.status, label).toBe(422);
      expect((await response.json()).errors, label).toEqual(errors);
    }
    expect(await db.aiTask.count()).toBe(taskCountBefore);
    expect(await db.agentWorkflowJob.count({ where: { task: { requesterId: ownerId } } })).toBe(0);

    // The Admin AI Assistant slugs stay accepted and store only normalised values.
    const accepted = await createAdminAiTask(jsonRequest("http://localhost/api/v1/admin/ai-tasks", {
      ...valid,
      objective: "  Queue the operations summary  ",
      sensitivity: "top-secret",
      outputFormat: "pdf",
      executeNow: false,
    }));
    expect(accepted.status).toBe(201);
    const created = (await accepted.json()).data as { id: string; status: string };
    taskIds.push(created.id);
    expect(await db.aiTask.findUnique({ where: { id: created.id } })).toMatchObject({
      workflow: "executive-summary",
      objective: "Queue the operations summary",
      prompt: "Use the supplied test brief only.",
      sensitivity: "internal",
      outputFormat: "markdown",
      approvalRequired: true,
      status: "draft",
    });

    const taskUrl = `http://localhost/api/v1/admin/ai-tasks/${created.id}`;
    const patchRejected: Array<[string, unknown, string[]]> = [
      ["update objective over 500 characters", { objective: longObjective }, ["objective_too_long"]],
      ["update blank prompt", { prompt: "   " }, ["prompt_required"]],
      ["update mistyped objective", { objective: 42 }, ["objective_invalid"]],
      ["update prompt over 16,000 characters", { prompt: "p".repeat(16_001) }, ["prompt_too_long"]],
    ];
    for (const [label, body, errors] of patchRejected) {
      const response = await updateAiTask(jsonRequest(taskUrl, body, "PUT"), { params: Promise.resolve({ id: created.id }) });
      expect(response.status, label).toBe(422);
      expect((await response.json()).errors, label).toEqual(errors);
    }
    expect(await db.aiTask.findUnique({ where: { id: created.id } })).toMatchObject({
      objective: "Queue the operations summary",
      prompt: "Use the supplied test brief only.",
      status: "draft",
    });

    const patched = await updateAiTask(jsonRequest(taskUrl, { objective: "  Queue the revised summary  " }, "PUT"), {
      params: Promise.resolve({ id: created.id }),
    });
    expect(patched.status).toBe(200);
    expect(await db.aiTask.findUnique({ where: { id: created.id } })).toMatchObject({ objective: "Queue the revised summary" });
    expect(await db.aiTask.count()).toBe(taskCountBefore + 1);
  });

  it("connects admin, proposal, and SOP submission APIs to the same durable review queue", async () => {
    vi.mocked(runFreeAiRouter).mockClear();
    const suffix = randomUUID().replaceAll("-", "");
    const requesterId = `submitter-${suffix}`;
    const sessionId = `session-${requesterId}`;
    userIds.push(requesterId);
    await db.user.create({ data: { id: requesterId, email: `${requesterId}@example.invalid`, name: requesterId, role: "OWNER" } });
    await db.adminSession.create({ data: { id: sessionId, userId: requesterId, expiresAt: new Date(Date.now() + 60 * 60_000) } });
    const token = await createToken(requesterId, "OWNER", { sessionId, email: `${requesterId}@example.invalid`, name: requesterId });
    const cookie = `${AUTH_COOKIE}=${token}`;
    const adminTaskRequest = new NextRequest("http://localhost/api/v1/admin/ai-tasks", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        workflow: "executive-summary",
        objective: "Queue the operations summary",
        prompt: "Use the supplied test brief only.",
        executeNow: true,
        approvalRequired: true,
        preferredProvider: "groq",
        preferredModel: "test-model",
        tier: "fast",
      }),
    });
    const adminTaskResponse = await createAdminAiTask(adminTaskRequest);
    expect(adminTaskResponse.status).toBe(202);
    const adminTask = (await adminTaskResponse.json()).data as { id: string; status: string };
    taskIds.push(adminTask.id);
    expect(adminTask.status).toBe("queued");
    const adminJob = await db.agentWorkflowJob.findFirst({ where: { taskId: adminTask.id } });
    expect(adminJob).toMatchObject({ status: "queued", requestedProvider: "groq", requestedModel: "test-model", requestedTier: "fast" });

    const publicRequest = (path: string, ip: string, message: string) => new NextRequest(`http://localhost${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({ message }),
    });
    const proposalResponse = await createHigherStudyProposal(publicRequest(
      "/api/v1/higher-study/proposal",
      `203.0.113.${Math.floor(Math.random() * 200) + 20}`,
      "Research question, background and methodology from the applicant's supplied notes.",
    ));
    expect(proposalResponse.status).toBe(200);
    const proposalBody = await proposalResponse.json();
    const proposalTaskId = proposalBody.data.taskId as string;
    const proposalJobId = proposalBody.data.jobId as string;
    taskIds.push(proposalTaskId);
    expect(await db.agentWorkflowJob.findUnique({ where: { id: proposalJobId } })).toMatchObject({ taskId: proposalTaskId, status: "queued" });

    const sopResponse = await createSopDraft(publicRequest(
      "/api/v1/higher-study/sop",
      `203.0.113.${Math.floor(Math.random() * 200) + 20}`,
      "Applicant supplied Statement of Purpose draft. Preserve facts and do not invent credentials.",
    ));
    expect(sopResponse.status).toBe(200);
    const sopBody = await sopResponse.json();
    const sopTaskId = sopBody.data.taskId as string;
    const sopJobId = sopBody.data.jobId as string;
    taskIds.push(sopTaskId);
    expect(await db.agentWorkflowJob.findUnique({ where: { id: sopJobId } })).toMatchObject({ taskId: sopTaskId, status: "queued" });
    expect(runFreeAiRouter).not.toHaveBeenCalled();

    const processed = await processAgentWorkflowQueue({ limit: 3 });
    expect(processed).toMatchObject({ claimed: 3, completed: 3, failed: 0, lostLease: 0 });
    expect(runFreeAiRouter).toHaveBeenCalledTimes(3);
    for (const id of [adminTask.id, proposalTaskId, sopTaskId]) {
      expect(await db.aiTask.findUnique({ where: { id } })).toMatchObject({ status: "awaiting-approval", approvalRequired: true });
    }
  });

  it("claims a requeued job against its own attempt budget and notifies the requester after the result commits", async () => {
    vi.mocked(runFreeAiRouter).mockClear();
    const suffix = randomUUID().replaceAll("-", "");
    const requesterId = `budget-owner-${suffix}`;
    userIds.push(requesterId);
    await db.user.create({ data: { id: requesterId, email: `${requesterId}@example.invalid`, name: requesterId, role: "OWNER" } });

    const objective = "Respect a per-job attempt budget";
    const task = await db.aiTask.create({
      data: {
        requesterId,
        workflow: "executive-linkedin-post",
        objective,
        prompt: "Use only this test brief.",
        approvalRequired: true,
        status: "queued",
      },
    });
    taskIds.push(task.id);
    // Requeued before generation on its third attempt; the budget allows two more.
    const jobId = `budget-${suffix}`;
    await db.agentWorkflowJob.create({
      data: { id: jobId, taskId: task.id, status: "queued", attempts: 3, maxAttempts: 5, requestedProvider: "auto" },
    });

    const result = await processAgentWorkflowQueue({ limit: 1 });

    expect(result).toMatchObject({ claimed: 1, completed: 1, failed: 0, cancelled: 0, lostLease: 0 });
    expect(runFreeAiRouter).toHaveBeenCalledTimes(1);
    expect(await db.agentWorkflowJob.findUnique({ where: { id: jobId } })).toMatchObject({ status: "completed", attempts: 4 });
    expect(await db.aiTask.findUnique({ where: { id: task.id } })).toMatchObject({ status: "awaiting-approval" });
    expect(await db.notification.findFirst({ where: { userId: requesterId, type: "ai_task" } })).toMatchObject({
      title: `AI draft ready for approval: ${objective}`,
      link: "/admin/approvals",
    });
  });

  it("closes a job as a state conflict, never a provider failure, when the task changes during generation", async () => {
    vi.mocked(runFreeAiRouter).mockClear();
    const suffix = randomUUID().replaceAll("-", "");
    const requesterId = `conflict-owner-${suffix}`;
    userIds.push(requesterId);
    await db.user.create({ data: { id: requesterId, email: `${requesterId}@example.invalid`, name: requesterId, role: "OWNER" } });

    const task = await db.aiTask.create({
      data: {
        requesterId,
        workflow: "executive-linkedin-post",
        objective: "Operator cancels while the provider is running",
        prompt: "Use only this test brief.",
        approvalRequired: true,
        status: "queued",
      },
    });
    taskIds.push(task.id);
    const jobId = `conflict-${suffix}`;
    await db.agentWorkflowJob.create({
      data: { id: jobId, taskId: task.id, status: "queued", attempts: 0, maxAttempts: 3, requestedProvider: "auto" },
    });
    vi.mocked(runFreeAiRouter).mockImplementationOnce(async () => {
      await db.aiTask.updateMany({ where: { id: task.id }, data: { status: "cancelled" } });
      return {
        content: "Drafted output from the test provider.",
        providerUsed: "unorouter",
        providerName: "Test provider",
        modelUsed: "test-model",
        tierUsed: "fast",
        cached: false,
        latencyMs: 7,
        fallbackTrail: [],
        toolTraces: [],
        generatedImages: [],
      };
    });

    const result = await processAgentWorkflowQueue({ limit: 1 });

    expect(result).toMatchObject({ claimed: 1, completed: 0, failed: 0, cancelled: 1, lostLease: 0 });
    expect(await db.agentWorkflowJob.findUnique({ where: { id: jobId } })).toMatchObject({
      status: "failed",
      errorCode: "task_state_changed",
      leaseToken: null,
      leaseUntil: null,
    });
    // The operator's state is preserved and no provider failure is reported.
    expect(await db.aiTask.findUnique({ where: { id: task.id } })).toMatchObject({ status: "cancelled", result: null });
    expect(await db.auditLog.findFirst({ where: { action: "agent.workflow_cancelled", resourceId: jobId } })).not.toBeNull();
    expect(await db.auditLog.findFirst({ where: { action: "agent.workflow_failed", resourceId: jobId } })).toBeNull();
  });

  it("leaves a job owned by another lease untouched when a task state conflict is closed", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const requesterId = `lease-owner-${suffix}`;
    userIds.push(requesterId);
    await db.user.create({ data: { id: requesterId, email: `${requesterId}@example.invalid`, name: requesterId, role: "OWNER" } });
    const task = await db.aiTask.create({
      data: {
        requesterId,
        workflow: "executive-linkedin-post",
        objective: "Another worker owns this lease",
        prompt: "Use only this test brief.",
        approvalRequired: true,
        status: "cancelled",
      },
    });
    taskIds.push(task.id);
    const jobId = `lease-${suffix}`;
    await db.agentWorkflowJob.create({
      data: {
        id: jobId,
        taskId: task.id,
        status: "running",
        attempts: 1,
        maxAttempts: 3,
        requestedProvider: "auto",
        leaseToken: `current-lease-${suffix}`,
        leaseUntil: new Date(Date.now() + 60_000),
      },
    });

    const closed = await cancelWorkflowJobForTaskState(
      { id: jobId, taskId: task.id, leaseToken: `stale-lease-${suffix}` },
      "task_not_queued",
    );

    expect(closed).toBe(false);
    expect(await db.agentWorkflowJob.findUnique({ where: { id: jobId } })).toMatchObject({
      status: "running",
      leaseToken: `current-lease-${suffix}`,
      errorCode: null,
    });

    const owned = await cancelWorkflowJobForTaskState(
      { id: jobId, taskId: task.id, leaseToken: `current-lease-${suffix}` },
      "task_not_queued",
    );

    expect(owned).toBe(true);
    expect(await db.agentWorkflowJob.findUnique({ where: { id: jobId } })).toMatchObject({
      status: "failed",
      errorCode: "task_not_queued",
      leaseToken: null,
      leaseUntil: null,
    });
    expect(await db.aiTask.findUnique({ where: { id: task.id } })).toMatchObject({ status: "cancelled" });
  });

  it("keeps a committed result when the requester notification cannot be stored, and logs the failure", async () => {
    vi.mocked(runFreeAiRouter).mockClear();
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    await db.$executeRawUnsafe(
      "CREATE TRIGGER reject_ai_task_notification BEFORE INSERT ON Notification WHEN NEW.type = 'ai_task' " +
        "BEGIN SELECT RAISE(ABORT, 'notification storage unavailable'); END",
    );
    try {
      const suffix = randomUUID().replaceAll("-", "");
      const requesterId = `notify-owner-${suffix}`;
      userIds.push(requesterId);
      await db.user.create({ data: { id: requesterId, email: `${requesterId}@example.invalid`, name: requesterId, role: "OWNER" } });
      const task = await db.aiTask.create({
        data: {
          requesterId,
          workflow: "executive-linkedin-post",
          objective: "Result must survive a notification failure",
          prompt: "Use only this test brief.",
          approvalRequired: true,
          status: "queued",
        },
      });
      taskIds.push(task.id);
      const jobId = `notify-${suffix}`;
      await db.agentWorkflowJob.create({
        data: { id: jobId, taskId: task.id, status: "queued", attempts: 0, maxAttempts: 3, requestedProvider: "auto" },
      });

      const result = await processAgentWorkflowQueue({ limit: 1 });

      expect(result).toMatchObject({ claimed: 1, completed: 1, failed: 0 });
      expect(await db.agentWorkflowJob.findUnique({ where: { id: jobId } })).toMatchObject({ status: "completed" });
      const stored = await db.aiTask.findUnique({ where: { id: task.id } });
      expect(stored).toMatchObject({ status: "awaiting-approval" });
      expect(stored?.result).toContain("Drafted output from the test provider.");
      expect(await db.notification.count({ where: { userId: requesterId } })).toBe(0);
      expect(warn).toHaveBeenCalledWith(
        "agent workflow notification could not be created",
        expect.objectContaining({ jobId, taskId: task.id }),
      );
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS reject_ai_task_notification");
      warn.mockRestore();
    }
  });
});
