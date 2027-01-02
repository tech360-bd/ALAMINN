import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { hasPermission, isPrivilegedRole } from "@/lib/rbac";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { db } from "@/lib/db";
import {
  SPECIALIST_REGISTRY,
  decideAndResumeOrchestrationRun,
  executeOrchestrationRun,
} from "@/lib/personal-intelligence/orchestrator";
import { getUnifiedProviderIntelligenceRegistry } from "@/lib/personal-intelligence/provider-intelligence";
import { isEmergencyStopActive } from "@/lib/personal-intelligence/crypto-envelope";
import {
  dispatchIsolatedWorktreeProposal,
  inspectAuthorizedFile,
  listAuthorizedDirectory,
} from "@/lib/personal-intelligence/coding-sandbox";

export const dynamic = "force-dynamic";

const RunOrchestrationSchema = z.object({
  action: z.literal("run").default("run"),
  goal: z.string().trim().min(3).max(2_000),
  workflowTemplate: z.string().max(120).optional(),
});

const DecideRunSchema = z.object({
  action: z.literal("decide"),
  runId: z.string().trim().min(1).max(191),
  decision: z.enum(["approve", "reject"]),
});

const CodingInspectSchema = z.object({
  action: z.literal("coding_inspect"),
  path: z.string().max(240).optional(),
  dir: z.string().max(240).optional(),
});

const CodingWorktreeSchema = z.object({
  action: z.literal("coding_worktree"),
  edits: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(240),
        newContent: z.string().max(100_000),
      })
    )
    .min(1)
    .max(4),
  vitestTarget: z.string().max(240).optional(),
});

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const [runs, providerRegistry] = await Promise.all([
    db.orchestrationRun.findMany({
      where: { userId: guard.session.userId },
      orderBy: { startedAt: "desc" },
      take: 25,
    }),
    getUnifiedProviderIntelligenceRegistry(),
  ]);

  return ok({
    specialists: Object.values(SPECIALIST_REGISTRY),
    providerRegistry,
    runs: runs.map((r) => ({
      id: r.id,
      workflowTemplate: r.workflowTemplate,
      goalSummary: r.goalSummary,
      selectedSpecialists: JSON.parse(r.selectedSpecialists || "[]"),
      status: r.status,
      stepsCompleted: r.stepsCompleted,
      maxSteps: r.maxSteps,
      tokensUsed: r.tokensUsed,
      pendingApproval: r.pendingApprovalJson ? JSON.parse(r.pendingApprovalJson) : null,
      outputSummary: r.outputSummary,
      errorDetails: r.errorDetails,
      startedAt: r.startedAt.toISOString(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`pi-orchestrator:${guard.session.userId}`, 25, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const raw = await readJson<Record<string, unknown>>(req);
  if (!raw) return fail("Invalid JSON payload.", ["invalid_json"], 400);

  const isOwner = isPrivilegedRole(guard.session.role);
  const canSecurityAdmin = isOwner && hasPermission(guard.session.role, "security_settings.update");

  if (raw.action === "decide") {
    if (!isOwner) {
      return fail(
        "Only OWNER or SUPER_ADMIN accounts may approve or reject privileged orchestration actions.",
        ["forbidden"],
        403
      );
    }
    const parsed = DecideRunSchema.safeParse(raw);
    if (!parsed.success) return fail("Invalid approval decision.", ["invalid_decision"], 400);
    try {
      const updated = await decideAndResumeOrchestrationRun({
        runId: parsed.data.runId,
        actorUserId: guard.session.userId,
        decision: parsed.data.decision,
      });
      await writeAudit(
        guard.session,
        `orchestrator.run.${parsed.data.decision}`,
        "OrchestrationRun",
        updated.id
      );
      return ok({ run: updated }, `Orchestration run ${parsed.data.decision}d.`);
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === "EMERGENCY_STOP_ACTIVE") {
        return fail("Emergency Execution Stop is active.", ["emergency_stop_active"], 423);
      }
      return fail("The orchestration decision could not be completed.", ["decision_failed"], 400);
    }
  }

  if (raw.action === "coding_inspect") {
    if (!canSecurityAdmin) {
      return fail(
        "Repository inspection requires OWNER or SUPER_ADMIN privileges (security_settings.update).",
        ["forbidden"],
        403
      );
    }
    const parsed = CodingInspectSchema.safeParse(raw);
    if (!parsed.success) return fail("Invalid coding_inspect payload.", ["invalid_inspect"], 400);
    try {
      const result = parsed.data.path
        ? inspectAuthorizedFile(parsed.data.path)
        : listAuthorizedDirectory(parsed.data.dir || "src/lib/personal-intelligence");
      await writeAudit(guard.session, "coding_agent.inspect", "Repository", parsed.data.path || parsed.data.dir || "src/lib");
      return ok({ result }, "Authorized repository path inspected.");
    } catch (e) {
      const code = (e as { code?: string })?.code || "inspect_blocked";
      return fail(e instanceof Error ? e.message : "Path inspection blocked.", [code], 403);
    }
  }

  if (raw.action === "coding_worktree") {
    if (!canSecurityAdmin) {
      return fail(
        "Isolated coding worktree proposals require OWNER or SUPER_ADMIN privileges (security_settings.update).",
        ["forbidden"],
        403
      );
    }
    const parsed = CodingWorktreeSchema.safeParse(raw);
    if (!parsed.success) return fail("Invalid coding_worktree payload.", ["invalid_worktree"], 400);
    const stop = await isEmergencyStopActive();
    if (stop.halted) return fail("Emergency Execution Stop is active.", ["emergency_stop_active"], 423);
    try {
      const worktreeResult = await dispatchIsolatedWorktreeProposal({
        edits: parsed.data.edits,
        vitestTarget: parsed.data.vitestTarget,
      });
      await writeAudit(
        guard.session,
        "coding_agent.worktree_proposal",
        "RepositoryWorktree",
        worktreeResult.workspaceId,
        {
          modifiedFiles: worktreeResult.modifiedFiles,
          testPassed: worktreeResult.testPassed,
        }
      );
      return ok({ worktreeResult }, "Isolated worktree diff and verification completed (main tree untouched).");
    } catch (e) {
      const code = (e as { code?: string })?.code || "worktree_blocked";
      return fail(
        e instanceof Error ? e.message : "Worktree proposal blocked.",
        [code],
        code === "SANDBOX_WORKER_UNAVAILABLE" || code === "SANDBOX_EXECUTION_DISABLED" ? 503 : 403
      );
    }
  }

  const parsed = RunOrchestrationSchema.safeParse({ ...raw, action: "run" });
  if (!parsed.success) {
    return fail("Provide a valid orchestration goal.", ["invalid_goal"], 400);
  }

  // Never grant `private_owner` trust boundary to non-owner roles.
  const trustBoundary = isOwner ? "private_owner" : "public_visitor";
  try {
    const run = await executeOrchestrationRun({
      userId: guard.session.userId,
      trustBoundary,
      goal: parsed.data.goal,
      workflowTemplate: parsed.data.workflowTemplate,
    });
    await writeAudit(guard.session, "orchestrator.run.start", "OrchestrationRun", run.runId, {
      specialist: run.specialist.id,
      status: run.status,
    });
    return ok({ run }, "Orchestration run executed.");
  } catch (e) {
    const code = (e as { code?: string })?.code || "orchestration_failed";
    return fail(
      code === "EMERGENCY_STOP_ACTIVE" ? "Emergency Execution Stop is active." : "Orchestration could not be completed.",
      [code],
      code === "EMERGENCY_STOP_ACTIVE" ? 423 : 400
    );
  }
}
