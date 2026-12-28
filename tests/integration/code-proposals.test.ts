import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], { encoding: "utf8" }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});
vi.mock("@/lib/agent/local-code-worker", () => ({ generateLocalCodeProposal: vi.fn(), localCodeWorkerConfig: () => ({ enabled: true, model: "mock-local" }) }));
vi.mock("@/lib/ai/free-router", () => ({ runFreeAiRouter: vi.fn() }));

import { db } from "@/lib/db";
import { AUTH_COOKIE, createToken } from "@/lib/auth/jwt";
import { createCodeProposalDraft } from "@/lib/agent/code-proposal-service";
import { CodeProposalInputSchema, proposalTaskId, validateModelProposal } from "@/lib/agent/code-proposals";
import { generateLocalCodeProposal } from "@/lib/agent/local-code-worker";
import { generateAiTaskDraft } from "@/lib/ai/workflow-executor";
import { runFreeAiRouter } from "@/lib/ai/free-router";
import { GET, POST } from "@/app/api/v1/admin/ai-agent/code-proposals/route";
import { POST as rerunTask, PUT as overwriteTask } from "@/app/api/v1/admin/ai-tasks/[id]/route";

const path = "src/lib/agent/evolvable/draft-label.ts";
const makeInput = () => CodeProposalInputSchema.parse({
  requestId: randomUUID(), delegation: "ai_task.create_draft", objective: "Handle invalid counts safely",
  files: [{ path, content: "old\n" }], feedback: "User-observed failure",
});
const modelOutput = { summary: "Improved", changes: [{ path, content: "new\n" }], suggestedChecks: [] };
const base = "http://localhost/api/v1/admin/ai-agent/code-proposals";
const req = (cookie: string, body?: unknown) => new NextRequest(base, {
  method: body === undefined ? "GET" : "POST", headers: { cookie, "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

async function actor(role = "OWNER") {
  const id = `code-test-${randomUUID()}`;
  const email = `${id}@example.invalid`;
  const sessionId = `session-${id}`;
  await db.user.create({ data: { id, email, name: id, role } });
  await db.adminSession.create({ data: { id: sessionId, userId: id, expiresAt: new Date(Date.now() + 3600_000) } });
  return { id, cookie: `${AUTH_COOKIE}=${await createToken(id, role, { sessionId, email, name: id })}` };
}

beforeEach(() => {
  vi.mocked(generateLocalCodeProposal).mockReset().mockImplementation(async (input) => validateModelProposal(modelOutput, input, "mock-local"));
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await db.$disconnect();
  rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
});

describe("delegated local code proposal drafts (disposable database, mocked inference)", () => {
  it("requires authentication, current RBAC and exact explicit delegation before inference", async () => {
    expect((await GET(req(""))).status).toBe(401);
    const viewer = await actor("VIEWER");
    expect((await POST(req(viewer.cookie, makeInput()))).status).toBe(403);
    const owner = await actor();
    expect((await POST(req(owner.cookie, { ...makeInput(), delegation: undefined }))).status).toBe(422);
    expect((await POST(req(owner.cookie, { ...makeInput(), role: "SUPER_ADMIN" }))).status).toBe(422);
    expect(generateLocalCodeProposal).not.toHaveBeenCalled();
  });

  it("saves only a draft, atomically audits it, replays exactly, and scopes request IDs to the actor", async () => {
    const owner = await actor();
    const other = await actor();
    const input = makeInput();
    const response = await POST(req(owner.cookie, input));
    expect(response.status).toBe(201);
    const saved = (await response.json()).data;
    const task = await db.aiTask.findUniqueOrThrow({ where: { id: saved.taskId } });
    expect(task).toMatchObject({ requesterId: owner.id, status: "draft", approvalRequired: true, sensitivity: "confidential", workflow: "code-improvement-proposal" });
    expect(JSON.parse(task.result!)).toMatchObject({ applied: false, verification: "not_run", provider: "local-ollama" });
    expect(await db.agentWorkflowJob.count({ where: { taskId: task.id } })).toBe(0);
    expect(await db.aiApproval.count({ where: { taskId: task.id } })).toBe(0);
    const audits = await db.auditLog.findMany({ where: { resourceId: task.id } });
    expect(audits).toHaveLength(1);
    expect(audits[0].meta).not.toContain("old");
    expect(audits[0].meta).not.toContain(input.feedback);

    expect((await POST(req(owner.cookie, input))).status).toBe(200);
    expect((await POST(req(owner.cookie, { ...input, objective: "A different authorized objective" }))).status).toBe(409);
    expect(generateLocalCodeProposal).toHaveBeenCalledTimes(1);
    expect((await POST(req(other.cookie, input))).status).toBe(201);
    expect(proposalTaskId(other.id, input.requestId)).not.toBe(task.id);
    expect(await db.auditLog.count({ where: { resourceId: task.id } })).toBe(1);
  });

  it("persists only one task and audit when concurrent generators finish the same request", async () => {
    const owner = await actor();
    const request = makeInput();
    const run = () => createCodeProposalDraft({ userId: owner.id, request, reauthorize: async () => {} });
    const results = await Promise.all([run(), run()]);
    expect(results[0].taskId).toBe(results[1].taskId);
    expect(results.map((result) => result.replayed).sort()).toEqual([false, true]);
    expect(await db.aiTask.count({ where: { id: results[0].taskId } })).toBe(1);
    expect(await db.auditLog.count({ where: { resourceId: results[0].taskId } })).toBe(1);
  });

  it("rolls back the draft if its audit cannot be written", async () => {
    const owner = await actor();
    const request = makeInput();
    await db.$executeRawUnsafe("CREATE TRIGGER reject_code_proposal_audit BEFORE INSERT ON AuditLog WHEN NEW.action = 'agent.code_proposal.draft_created' BEGIN SELECT RAISE(ABORT, 'test audit failure'); END");
    try {
      await expect(createCodeProposalDraft({ userId: owner.id, request, reauthorize: async () => {} })).rejects.toThrow();
      expect(await db.aiTask.findUnique({ where: { id: proposalTaskId(owner.id, request.requestId) } })).toBeNull();
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER reject_code_proposal_audit");
    }
  });

  it("rechecks authorization after inference and writes nothing if permission was revoked", async () => {
    const owner = await actor();
    const input = makeInput();
    vi.mocked(generateLocalCodeProposal).mockImplementationOnce(async (request) => {
      await db.user.update({ where: { id: owner.id }, data: { role: "VIEWER" } });
      return validateModelProposal(modelOutput, request, "mock-local");
    });
    expect((await POST(req(owner.cookie, input))).status).toBe(403);
    expect(await db.aiTask.findUnique({ where: { id: proposalTaskId(owner.id, input.requestId) } })).toBeNull();
  });

  it("does not write on inference failure or cancellation", async () => {
    const owner = await actor();
    const request = makeInput();
    vi.mocked(generateLocalCodeProposal).mockRejectedValueOnce(new Error("failure"));
    await expect(createCodeProposalDraft({ userId: owner.id, request, reauthorize: async () => {} })).rejects.toThrow();
    vi.mocked(generateLocalCodeProposal).mockImplementationOnce(async (input) => validateModelProposal(modelOutput, input, "mock-local"));
    await expect(createCodeProposalDraft({ userId: owner.id, request, signal: AbortSignal.abort(), reauthorize: async () => {} })).rejects.toMatchObject({ code: "code_proposal_cancelled" });
    expect(await db.aiTask.findUnique({ where: { id: proposalTaskId(owner.id, request.requestId) } })).toBeNull();
  });

  it("locks generic reruns/overwrites and refuses the general provider fallback", async () => {
    const owner = await actor();
    const input = makeInput();
    const saved = await createCodeProposalDraft({ userId: owner.id, request: input, reauthorize: async () => {} });
    const ctx = { params: Promise.resolve({ id: saved.taskId }) };
    expect((await rerunTask(req(owner.cookie, {}), ctx)).status).toBe(409);
    const put = new NextRequest(base, { method: "PUT", headers: { cookie: owner.cookie, "content-type": "application/json" }, body: JSON.stringify({ result: "forged result" }) });
    expect((await overwriteTask(put, ctx)).status).toBe(409);
    await expect(generateAiTaskDraft(saved.taskId)).rejects.toThrow("Review-only code proposals cannot use the general workflow executor");
    expect(runFreeAiRouter).not.toHaveBeenCalled();
    expect(await db.agentWorkflowJob.count({ where: { taskId: saved.taskId } })).toBe(0);
  });

  it("bounds the streamed request body before inference", async () => {
    const owner = await actor();
    const oversized = new NextRequest(base, { method: "POST", headers: { cookie: owner.cookie }, body: "x".repeat(80_001) });
    expect((await POST(oversized)).status).toBe(413);
    expect(generateLocalCodeProposal).not.toHaveBeenCalled();
  });
});
