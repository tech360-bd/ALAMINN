import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";

const planDraft = JSON.stringify({
  summary: "Prepare a practical growth plan with clear validation steps and owner review before action.",
  tasks: [
    { agentId: "strategy", title: "Define growth strategy", brief: "Set the positioning, target audience assumptions, channel choices, risks and owner approval checkpoints for this supplied business goal.", dependsOn: [] },
    { agentId: "content", title: "Draft growth content", brief: "Prepare a private content draft grounded in supplied facts only and identify any claims that still need verification.", dependsOn: ["strategy"] },
  ],
});

const { isolatedDbPath } = vi.hoisted(() => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], { encoding: "utf8" }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});

vi.mock("@/lib/ai/free-router", () => ({
  runFreeAiRouter: vi.fn(async () => ({ content: planDraft, providerUsed: "test-provider", providerName: "Test provider", modelUsed: "test-model", tierUsed: "flagship", cached: false, latencyMs: 1, fallbackTrail: [], toolTraces: [], generatedImages: [] })),
}));

import { db } from "@/lib/db";
import { AUTH_COOKIE, createToken } from "@/lib/auth/jwt";
import { processAgentWorkflowQueue } from "@/lib/agent/workflow-queue";
import { POST as createPlan, GET as listPlans } from "@/app/api/v1/admin/ai-workforce/plans/route";
import { GET as readPlan, POST as queueTasks } from "@/app/api/v1/admin/ai-workforce/plans/[id]/route";

describe("owner-governed AI Workforce plan persistence and queueing", () => {
  const userIds: string[] = [];
  const taskIds: string[] = [];
  const jobIds: string[] = [];

  afterAll(async () => {
    await db.agentWorkflowJob.deleteMany({ where: { id: { in: jobIds } } });
    await db.aiTask.deleteMany({ where: { id: { in: taskIds } } });
    await db.adminSession.deleteMany({ where: { userId: { in: userIds } } });
    await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  it("persists a fixed-roster plan as approval-gated drafts and queues only an explicitly selected task", async () => {
    const userId = `workforce-owner-${randomUUID().replaceAll("-", "")}`;
    const viewerId = `workforce-viewer-${randomUUID().replaceAll("-", "")}`;
    userIds.push(userId, viewerId);
    await db.user.create({ data: { id: userId, email: `${userId}@example.invalid`, name: "Workforce Owner", role: "OWNER" } });
    await db.user.create({ data: { id: viewerId, email: `${viewerId}@example.invalid`, name: "Workforce Viewer", role: "VIEWER" } });
    await db.adminSession.createMany({ data: [userId, viewerId].map((id) => ({ id: `session-${id}`, userId: id, expiresAt: new Date(Date.now() + 60 * 60_000) })) });
    const token = await createToken(userId, "OWNER", { sessionId: `session-${userId}`, email: `${userId}@example.invalid`, name: "Workforce Owner" });
    const viewerToken = await createToken(viewerId, "VIEWER", { sessionId: `session-${viewerId}`, email: `${viewerId}@example.invalid`, name: "Workforce Viewer" });
    const headers = { cookie: `${AUTH_COOKIE}=${token}`, "content-type": "application/json", origin: "http://localhost" };
    const request = (url: string, body: unknown, method = "POST") => new NextRequest(url, { method, headers, body: JSON.stringify(body) });

    const goal = "Prepare a measured launch plan for the new consulting service with a clear two-week timeline.";
    const notOwner = await createPlan(new NextRequest("http://localhost/api/v1/admin/ai-workforce/plans", { method: "POST", headers: { ...headers, cookie: `${AUTH_COOKIE}=${viewerToken}` }, body: JSON.stringify({ goal, ownerConfirmed: true }) }));
    expect(notOwner.status).toBe(403);
    const missingConfirmation = await createPlan(request("http://localhost/api/v1/admin/ai-workforce/plans", { goal }));
    expect(missingConfirmation.status).toBe(400);

    const created = await createPlan(request("http://localhost/api/v1/admin/ai-workforce/plans", {
      goal,
      ownerConfirmed: true,
    }));
    expect(created.status).toBe(201);
    const createdData = (await created.json()).data;
    expect(createdData.tasks).toHaveLength(2);
    expect(createdData.tasks[0]).toMatchObject({ agentId: "strategy", status: "draft", approvalRequired: true });
    expect(createdData.tasks[1]).toMatchObject({ agentId: "content", dependsOn: ["strategy"], status: "draft", approvalRequired: true });
    const planId = createdData.id as string;
    taskIds.push(...createdData.tasks.map((task: { taskId: string }) => task.taskId), planId);

    const savedParent = await db.aiTask.findUnique({ where: { id: planId } });
    expect(savedParent?.result).toContain('"summary"');
    expect(savedParent?.status).toBe("draft");
    const storedTasks = await db.aiTask.findMany({ where: { id: { in: createdData.tasks.map((task: { taskId: string }) => task.taskId) } } });
    expect(storedTasks).toHaveLength(2);
    expect(storedTasks.every((task) => task.status === "draft" && task.approvalRequired)).toBe(true);

    const listed = await listPlans(new NextRequest("http://localhost/api/v1/admin/ai-workforce/plans", { headers: { cookie: `${AUTH_COOKIE}=${token}` } }));
    expect((await listed.json()).data.plans[0].id).toBe(planId);
    const loaded = await readPlan(new NextRequest(`http://localhost/api/v1/admin/ai-workforce/plans/${planId}`, { headers: { cookie: `${AUTH_COOKIE}=${token}` } }), { params: Promise.resolve({ id: planId }) });
    expect((await loaded.json()).data.tasks).toHaveLength(2);

    const routeContext = { params: Promise.resolve({ id: planId }) };
    const blocked = await queueTasks(request(`http://localhost/api/v1/admin/ai-workforce/plans/${planId}`, {
      taskIds: [createdData.tasks[1].taskId], ownerConfirmed: true,
    }), routeContext);
    expect(blocked.status).toBe(409);

    const queuedResponse = await queueTasks(request(`http://localhost/api/v1/admin/ai-workforce/plans/${planId}`, {
      taskIds: [createdData.tasks[0].taskId], ownerConfirmed: true,
    }), routeContext);
    expect(queuedResponse.status).toBe(202);
    const queued = (await queuedResponse.json()).data.queued;
    expect(queued).toHaveLength(1);
    jobIds.push(queued[0].jobId);
    expect(await db.aiTask.findUnique({ where: { id: createdData.tasks[0].taskId } })).toMatchObject({ status: "queued", approvalRequired: true });
    expect(await db.agentWorkflowJob.findUnique({ where: { id: queued[0].jobId } })).toMatchObject({ status: "queued", taskId: createdData.tasks[0].taskId });

    const workerResult = await processAgentWorkflowQueue({ limit: 1 });
    expect(workerResult).toMatchObject({ claimed: 1, completed: 1, failed: 0 });
    expect(await db.aiTask.findUnique({ where: { id: createdData.tasks[0].taskId } })).toMatchObject({ status: "awaiting-approval", approvalRequired: true, result: expect.stringContaining(planDraft) });
    expect(await db.agentWorkflowJob.findUnique({ where: { id: queued[0].jobId } })).toMatchObject({ status: "completed" });
  });
});
