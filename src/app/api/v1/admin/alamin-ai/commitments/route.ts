import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import {
  createCommitment,
  generateAccountabilityBriefing,
  listCommitments,
  processDueCommitmentReminders,
  transitionCommitment,
} from "@/lib/personal-intelligence/accountability-engine";

export const dynamic = "force-dynamic";

const CreateCommitmentSchema = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(4_000).optional(),
  priority: z.enum(["low", "medium", "high", "critical"]).optional(),
  dueAt: z.string().nullable().optional(),
  reminderAt: z.string().nullable().optional(),
  linkedProjectId: z.string().max(191).nullable().optional(),
  linkedContactId: z.string().max(191).nullable().optional(),
  syncCrmTask: z.boolean().optional(),
});

const TransitionSchema = z.object({
  commitmentId: z.string().trim().min(1).max(191),
  action: z.enum(["confirm", "reschedule", "snooze", "delegate", "cancel", "complete"]),
  dueAt: z.string().nullable().optional(),
  reminderAt: z.string().nullable().optional(),
  snoozeUntil: z.string().nullable().optional(),
  waitingOnLabel: z.string().max(240).nullable().optional(),
  delegatedToContactId: z.string().max(191).nullable().optional(),
  completionEvidence: z.string().max(2_000).nullable().optional(),
  syncCrmTask: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const url = new URL(req.url);
  const horizon = url.searchParams.get("briefing") === "weekly" ? "weekly" : "daily";

  // Automatically process any due reminders on read without closing overdue tasks
  const reminderDispatch = await processDueCommitmentReminders({
    userId: guard.session.userId,
  });

  const [commitments, briefing] = await Promise.all([
    listCommitments({ userId: guard.session.userId, limit: 120 }),
    generateAccountabilityBriefing({ userId: guard.session.userId, horizon }),
  ]);

  return ok({
    commitments,
    briefing,
    remindersFiredNow: reminderDispatch.firedCount,
  });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`pi-commitments:${guard.session.userId}`, 40, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const raw = await readJson(req);
  const parsed = CreateCommitmentSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      parsed.error.issues[0]?.message || "Invalid commitment payload.",
      ["invalid_commitment"],
      400
    );
  }

  try {
    const commitment = await createCommitment({
      userId: guard.session.userId,
      ...parsed.data,
      syncCrmTask: parsed.data.syncCrmTask ?? true,
    });
    await writeAudit(
      guard.session,
      "accountability.commitment.create",
      "AccountabilityCommitment",
      commitment.id,
      { stage: commitment.stage, linkedTaskId: commitment.linkedTaskId }
    );
    return ok({ commitment }, "Commitment created.", {}, 201);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Failed to create commitment.", ["create_failed"], 400);
  }
}

export async function PATCH(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.update");
  if (guard.denied) return guard.response;

  const raw = await readJson(req);
  const parsed = TransitionSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      parsed.error.issues[0]?.message || "Invalid commitment transition.",
      ["invalid_transition"],
      400
    );
  }

  try {
    const updated = await transitionCommitment({
      userId: guard.session.userId,
      ...parsed.data,
    });
    if (!updated) return fail("Commitment not found.", ["not_found"], 404);

    await writeAudit(
      guard.session,
      `accountability.commitment.${parsed.data.action}`,
      "AccountabilityCommitment",
      updated.id,
      { stage: updated.stage, isOverdue: updated.isOverdue }
    );
    return ok({ commitment: updated }, `Commitment updated (${parsed.data.action}).`);
  } catch (e) {
    const code = (e as { code?: string })?.code || "transition_failed";
    return fail(e instanceof Error ? e.message : "Transition rejected.", [code], 400);
  }
}
