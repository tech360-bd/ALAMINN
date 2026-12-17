import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { hasPermission, isPrivilegedRole } from "@/lib/rbac";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import {
  REUSABLE_WORKFLOW_TEMPLATES,
  listSkills,
  reviewOrRollbackSkill,
  stageSkillPackage,
} from "@/lib/personal-intelligence/skill-registry";

export const dynamic = "force-dynamic";

const StageSkillSchema = z.object({
  slug: z.string().trim().min(3).max(80),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().min(10).max(2_000),
  category: z.string().trim().min(2).max(60),
  author: z.string().max(120).optional(),
  sourceUri: z.string().max(400).optional(),
  license: z.string().max(120).optional(),
  version: z.string().max(40).optional(),
  visibility: z.enum(["public_safe", "private"]).optional(),
  requiredTools: z.array(z.string().max(80)).max(20).optional(),
  requiredScopes: z.array(z.string().max(80)).max(20).optional(),
});

const DecisionSchema = z.object({
  slug: z.string().trim().min(2).max(80),
  decision: z.enum(["approve", "reject", "rollback"]),
});

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const skills = await listSkills({ includeQuarantined: true });
  return ok({
    skills,
    workflowTemplates: REUSABLE_WORKFLOW_TEMPLATES,
  });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`pi-skills:${guard.session.userId}`, 20, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const raw = await readJson(req);
  const parsed = StageSkillSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      parsed.error.issues[0]?.message || "Invalid skill package payload.",
      ["invalid_skill"],
      400
    );
  }

  const canOverwriteExisting =
    isPrivilegedRole(guard.session.role) &&
    hasPermission(guard.session.role, "security_settings.update");

  try {
    const staged = await stageSkillPackage({
      ...parsed.data,
      stagedById: guard.session.userId,
      allowOverwriteExisting: canOverwriteExisting,
    });
    await writeAudit(guard.session, "skill_registry.stage", "AgentSkillPackage", staged.skill.slug, {
      quarantined: staged.quarantined,
      reasons: staged.reasons,
    });
    return ok(
      staged,
      staged.quarantined
        ? "Skill quarantined due to security scan violations."
        : "Skill staged for owner security review before activation.",
      {},
      201
    );
  } catch (e) {
    const code = (e as { code?: string })?.code;
    return fail(
      e instanceof Error ? e.message : "Failed to stage skill.",
      [code || "stage_failed"],
      code === "SKILL_OVERWRITE_FORBIDDEN" ? 403 : 400
    );
  }
}

export async function PATCH(req: NextRequest) {
  const guard = await requirePermission(req, "security_settings.update");
  if (guard.denied) return guard.response;
  if (!isPrivilegedRole(guard.session.role)) {
    return fail("Only OWNER or SUPER_ADMIN accounts may approve, reject, or roll back skills.", ["forbidden"], 403);
  }

  const raw = await readJson(req);
  const parsed = DecisionSchema.safeParse(raw);
  if (!parsed.success) {
    return fail("Invalid skill governance decision.", ["invalid_decision"], 400);
  }

  try {
    const updated = await reviewOrRollbackSkill({
      actorUserId: guard.session.userId,
      slug: parsed.data.slug,
      decision: parsed.data.decision,
    });
    await writeAudit(
      guard.session,
      `skill_registry.${parsed.data.decision}`,
      "AgentSkillPackage",
      updated.slug,
      { approvalStatus: updated.approvalStatus }
    );
    return ok({ skill: updated }, `Skill ${parsed.data.decision} completed.`);
  } catch (e) {
    const code = (e as { code?: string })?.code;
    return fail(
      e instanceof Error ? e.message : "Skill review action failed.",
      [code || "review_failed"],
      code === "SKILL_SELF_APPROVAL_FORBIDDEN" ? 403 : 400
    );
  }
}
