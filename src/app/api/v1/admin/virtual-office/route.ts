import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import {
  checkAdminRateLimit,
  fail,
  ok,
  readJson,
  writeAudit,
} from "@/lib/admin-api-server";
import { DEPARTMENTS } from "@/lib/virtual-office/department-registry";
import { listSavedRepoChecks, saveRepoCheck } from "@/lib/virtual-office/task-store";
import { listOrgRepositories, auditRepositoryHealth } from "@/lib/virtual-office/github-service";
import { processBaharExecutiveCommand } from "@/lib/virtual-office/bahar-core";

export const dynamic = "force-dynamic";

const CommandSchema = z.object({
  message: z.string().min(1).max(2000),
  departmentId: z.string().optional(),
});

/**
 * GET /api/v1/admin/virtual-office
 * Returns complete Virtual Office operational state: departments, active tasks,
 * connected GitHub repositories, system telemetry, and recent decisions.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const [repos, health] = await Promise.all([
    listOrgRepositories("tech360-bd"),
    auditRepositoryHealth("tech360-bd/ALAMINN"),
  ]);

  const tasks = await listSavedRepoChecks();

  return ok({
    identity: {
      name: "Bahar AI (বাহার)",
      role: "Unified Autonomous Super Admin Operating System",
      avatarState: "standby",
      voiceCapability: "Bilingual (Bangla / English Natural Speech)",
      gpuRequirement: "0 (Pure CPU / Webhook Powered)",
    },
    departments: DEPARTMENTS.map((d) => {
      const own = tasks.filter((t) => t.departmentId === d.id);
      return {
        ...d,
        activeTasks: own.filter((t) => !["completed", "failed", "cancelled"].includes(t.status)).length,
        pendingApprovals: own.filter((t) => t.approvalStatus === "pending").length,
      };
    }),
    tasks,
    github: {
      organization: "tech360-bd",
      repositories: repos,
      currentRepoHealth: health,
    },
    systemTelemetry: {
      runtime: "Next.js 16 (App Router)",
      engine: "CAGE Governance & Central Specialist Orchestrator",
      emergencyStop: "Not implemented",
      riskTiers: ["L0 (Read-only)", "L1 (Reversible Internal)", "L2 (Authorized Ops)", "L3 (Business Impacting)", "L4 (Sensitive/Irreversible)"],
    },
  });
}

/**
 * POST /api/v1/admin/virtual-office
 * Receives natural Bangla or English voice/text commands from the owner,
 * converts them into actionable department workflows, executes L0/L1 tasks,
 * and records verifiable completion evidence.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`virtual-office:${guard.session.userId}`, 30, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const body = await readJson(req);
  const parsed = CommandSchema.safeParse(body);
  if (!parsed.success) {
    return fail("Invalid command payload.", ["invalid_request"], 400);
  }

  const result = await processBaharExecutiveCommand(
    parsed.data.message,
    (parsed.data.departmentId as any) || "executive",
    await listSavedRepoChecks()
  );

  // Keep the evidence of a repository check so it survives a restart.
  if (result.actionTaken === "github_audit_executed") {
    const { repos, health } = result.dataPayload;
    const saved = await saveRepoCheck(guard.session.userId, parsed.data.message, repos, health);
    result.reply = result.reply.replace(result.taskCreated.id, saved.id);
    result.replyBn = result.replyBn.replace(result.taskCreated.id, saved.id);
    result.taskCreated = saved;
  }

  await writeAudit(guard.session, "virtual_office.command_executed", "BaharAI", undefined, {
    action: result.actionTaken,
    department: result.departmentId,
    requiresApproval: result.requiresApproval,
  });

  return ok(result, "Command processed by Bahar AI.");
}
