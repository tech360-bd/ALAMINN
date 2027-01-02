import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { writeGridAudit } from "@/lib/grid/audit";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { canTransitionTask, isTerminal, planResumption } from "@/lib/grid/lifecycle";
import {
  createPlan,
  finaliseRun,
  runPlan,
  type ModelCall,
  type TaskPlan,
} from "@/lib/grid/orchestrator";
import { AGENT_WORKFORCE } from "@/lib/grid/workforce";
import { resolveAllProviderConfigs } from "@/lib/ai/free-providers";
import { runFreeAiRouter } from "@/lib/ai/free-router";
import { isEmergencyStopActive } from "@/lib/personal-intelligence/crypto-envelope";

/**
 * POST /api/v1/admin/intelligence-grid/tasks/[taskId]/run
 *
 * Executes a task. This is the only place in the Grid that calls a model, and it
 * is written so that "no provider configured" produces a recorded BLOCKED task
 * with a readable reason — not a simulated success.
 *
 * Flow:
 *   QUEUED → RUNNING → (plan) → (execute steps) → VALIDATING → COMPLETED
 *                                        ↘ FAILED / BLOCKED / NEEDS_HUMAN_REVIEW
 *
 * The model transport is built *after* checking that a provider is genuinely
 * configured. That ordering is deliberate: the engine is given a transport only
 * when one exists, so `runPlan`'s own "no model" branch is a second line of
 * defence rather than the only one.
 */

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ taskId: string }> };

function bad(message: string, status: number, errors: string[]) {
  return NextResponse.json({ success: false, message, data: null, meta: {}, errors }, { status });
}

/**
 * Build a transport over the existing free-provider router.
 *
 * Returns null when no provider holds credentials. The caller must treat null as
 * "cannot run" rather than substituting a stub — a stub here would be the exact
 * fabricated success the directive forbids.
 */
async function buildModelCall(): Promise<{ call: ModelCall | null; reason: string }> {
  const { providers } = await resolveAllProviderConfigs();
  const usable = providers.filter(
    (p) => p.enabled && p.configured && p.apiKey.length > 0 && p.spec.id !== "local-grounded",
  );

  if (usable.length === 0) {
    return {
      call: null,
      reason:
        "No AI provider is configured. Nineteen adapters are known to the router, but none holds credentials in this environment, so no model can be called.",
    };
  }

  const preferred = usable[0].spec.id;

  const call: ModelCall = async ({ systemPrompt, userPrompt, capabilityKey, signal }) => {
    try {
      const stop = await isEmergencyStopActive();
      if (stop.halted) {
        return { ok: false, error: "Emergency Execution Stop is active.", refused: true };
      }
      const result = await runFreeAiRouter({
        systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
        preferredProvider: preferred,
        ...(signal ? { signal } : {}),
        temperature: 0.2,
        maxTokens: 2000,
        bypassCache: true,
        cacheScope: { userId: "grid", role: "SYSTEM", agentId: "intelligence-grid", extraKey: capabilityKey },
      });

      const text = typeof result === "string" ? result : (result?.content ?? "");
      if (!text.trim()) {
        return { ok: false, error: "The provider returned an empty response." };
      }
      return {
        ok: true,
        text,
        providerId:
          typeof result === "object" && result !== null && result.providerName
            ? result.providerName
            : preferred,
        model:
          typeof result === "object" && result !== null
            ? (result.modelUsed ?? null)
            : null,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      // A rate limit is not a crash; naming it helps the operator decide whether
      // to retry now or later.
      const rateLimited = /429|rate.?limit|quota/i.test(message);
      return {
        ok: false,
        error: rateLimited ? `Provider rate limit reached: ${message.slice(0, 200)}` : message.slice(0, 300),
        refused: /refus|content.?policy|safety/i.test(message),
      };
    }
  };

  return { call, reason: `Using ${preferred}.` };
}

export async function POST(req: NextRequest, { params }: Params) {
  const auth = await requirePermission(req, "intelligence_grid.operate");
  if (auth.denied) return auth.response;

  const { taskId } = await params;
  const task = await db.gridTask.findUnique({
    where: { id: taskId },
    include: { steps: true },
  });
  if (!task) return bad("No such task.", 404, ["not_found"]);

  const stop = await isEmergencyStopActive();
  if (stop.halted) {
    return bad("Emergency Execution Stop is active.", 423, ["emergency_stop_active"]);
  }

  if (isTerminal(task.status)) {
    return bad(`${task.status} is terminal; a new task is required.`, 409, ["task_terminal"]);
  }
  if (task.status === "APPROVAL_REQUIRED") {
    return bad("This task is waiting for approval and cannot run.", 409, ["approval_pending"]);
  }

  // A PLANNED task that requires approval is parked here, explicitly, rather
  // than silently refused. Moving it to APPROVAL_REQUIRED makes the requirement
  // visible in the console and gives the approve action something to act on.
  if (task.status === "PLANNED" && task.approvalRequired) {
    const park = canTransitionTask("PLANNED", "APPROVAL_REQUIRED");
    if (park.ok) {
      await db.gridTask.update({ where: { id: task.id }, data: { status: "APPROVAL_REQUIRED" } });
      await writeGridAudit({
        action: "grid.task.awaiting_approval",
        resource: "grid_task",
        resourceId: task.id,
        actorId: auth.session.userId,
        actorRole: auth.session.role,
        result: "refused",
        meta: { from: "PLANNED", to: "APPROVAL_REQUIRED" },
      });
    }
    return bad(
      "This task requires approval before it can run. It has been parked in APPROVAL_REQUIRED.",
      409,
      ["approval_pending"],
    );
  }
  if (task.deadlineAt && task.deadlineAt.getTime() < Date.now()) {
    await db.gridTask.update({
      where: { id: task.id },
      data: { status: "EXPIRED", failureReason: "Deadline passed before the task ran.", finishedAt: new Date() },
    });
    return bad("The task deadline has passed.", 409, ["task_expired"]);
  }

  const toRunning = canTransitionTask(task.status, "RUNNING");
  if (!toRunning.ok) return bad(toRunning.reason ?? "Task cannot run from its current state.", 409, ["transition_refused"]);

  // ── Is there anything to run with? ────────────────────────────────────────
  const transport = await buildModelCall();
  if (!transport.call) {
    // Record the refusal on the task. A blocked task is a result, and leaving it
    // in QUEUED would make the console show an idle queue that is actually a
    // configuration gap.
    await db.gridTask.update({
      where: { id: task.id },
      data: {
        status: "BLOCKED",
        failureReason: transport.reason,
        finishedAt: new Date(),
      },
    });
    await writeGridAudit({
      action: "grid.task.blocked",
      resource: "grid_task",
      resourceId: task.id,
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      result: "refused",
      meta: { reason: "no_provider_configured" },
    });

    logger.warn("grid.task.blocked", { reference: task.reference, reason: "no_provider_configured" });

    return NextResponse.json(
      {
        success: false,
        message: transport.reason,
        data: { id: task.id, status: "BLOCKED" },
        meta: {},
        errors: ["no_provider_configured"],
      },
      { status: 409 },
    );
  }

  // ── Run (atomic optimistic claim prevents duplicate concurrent runs) ──────
  const claimed = await db.gridTask.updateMany({
    where: { id: task.id, status: task.status },
    data: { status: "RUNNING", attempts: { increment: 1 } },
  });
  if (claimed.count !== 1) {
    return bad(
      "Task state changed concurrently and could not be claimed for execution. Retry if eligible.",
      409,
      ["concurrent_transition"],
    );
  }

  let plan: TaskPlan;
  let degraded = false;
  let planNote = "";

  try {
    if (task.plan) {
      plan = JSON.parse(task.plan) as TaskPlan;
    } else {
      const created = await createPlan({
        objective: task.objective,
        availableAgents: AGENT_WORKFORCE.map((a) => ({ slug: a.slug, purpose: a.purpose })),
        modelCall: transport.call,
      });
      plan = { ...created.plan, objective: task.objective };
      degraded = created.degraded;
      planNote = created.note;

      // Persist the plan and its steps before executing, so a crash mid-run
      // leaves a resumable record rather than a task with no history.
      await db.gridTask.update({ where: { id: task.id }, data: { plan: JSON.stringify(plan) } });
      for (const [index, step] of plan.steps.entries()) {
        await db.gridTaskStep.upsert({
          where: { taskId_stepKey: { taskId: task.id, stepKey: step.stepKey } },
          create: {
            taskId: task.id,
            stepKey: step.stepKey,
            orderIndex: index,
            agentSlug: step.agentSlug,
            kind: step.kind,
            status: "PENDING",
          },
          update: {},
        });
      }
      await db.gridTask.update({ where: { id: task.id }, data: { status: "RUNNING" } });
    }

    const priorSteps = task.steps.map((s) => ({ stepKey: s.stepKey, kind: s.kind, status: s.status }));
    const resumption = planResumption(priorSteps);
    if (resumption.needsReview.length > 0) {
      // An interrupted irreversible step: stop and ask, do not guess.
      await db.gridTask.update({
        where: { id: task.id },
        data: {
          status: "NEEDS_HUMAN_REVIEW",
          failureReason: `Interrupted irreversible step(s) require a decision: ${resumption.needsReview.join(", ")}`,
        },
      });
      return NextResponse.json(
        {
          success: false,
          message: "An irreversible step was interrupted. A human must confirm whether its effect occurred before resuming.",
          data: { id: task.id, status: "NEEDS_HUMAN_REVIEW", needsReview: resumption.needsReview },
          meta: {},
          errors: ["irreversible_interrupted"],
        },
        { status: 409 },
      );
    }

    const runResult = await runPlan({
      plan,
      priorSteps,
      modelCall: transport.call,
      buildStepPrompt: (step, previous) => {
        const prior = Object.entries(previous)
          .map(([key, value]) => `## ${key}\n${value}`)
          .join("\n\n");
        return (
          `Objective: ${task.objective}\n\nYour step (${step.stepKey}): ${step.purpose}\n\n` +
          (prior ? `Output from completed steps:\n${prior}\n\nUse it as context. Do not redo prior steps.` : "")
        );
      },
    });

    // Record step outcomes.
    for (const outcome of runResult.outcomes) {
      try {
        await db.gridTaskStep.updateMany({
          where: { taskId: task.id, stepKey: outcome.stepKey },
          data: {
            status: outcome.status,
            output: outcome.output?.slice(0, 20_000) ?? null,
            errorMessage: outcome.error ?? null,
            finishedAt: new Date(),
          },
        });
      } catch (error) {
        // A step that ran but was not recorded is a resumption hazard: the next
        // attempt would treat it as never having happened. Say so loudly.
        logger.error("grid.task.step_persist_failed", {
          reference: task.reference,
          stepKey: outcome.stepKey,
          error: error instanceof Error ? error.message : "unknown",
        });
      }
    }

    // Validation requirements: every step that produced output must have
    // produced *something*. The engine refuses to validate with no requirements.
    const requirements = plan.steps.map((s) => ({ label: s.stepKey, minLength: 1 }));
    const outputs: Record<string, string> = {};
    for (const outcome of runResult.outcomes) {
      if (outcome.output) outputs[outcome.stepKey] = outcome.output;
    }

    const final = finaliseRun({
      status: "RUNNING",
      result: runResult,
      requirements,
      outputs,
    });

    const updated = await db.gridTask.update({
      where: { id: task.id },
      data: {
        status: final.status,
        validationNote: final.validation.ok ? final.reason : `${final.reason} Unmet: ${final.validation.unmet.join("; ")}`,
        failureReason: final.status === "COMPLETED" ? null : final.reason.slice(0, 4000),
        finishedAt: ["COMPLETED", "FAILED", "BLOCKED", "EXPIRED", "CANCELLED"].includes(final.status)
          ? new Date()
          : null,
      },
    });

    await writeGridAudit({
        action: "grid.task.ran",
        resource: "grid_task",
        resourceId: task.id,
        actorId: auth.session.userId,
        actorRole: auth.session.role,
        meta: {
          finalStatus: final.status,
          steps: plan.steps.length,
          degradedPlan: degraded,
        },
      });

    logger.info("grid.task.ran", { reference: task.reference, status: final.status, by: auth.session.email });

    return NextResponse.json({
      success: final.status === "COMPLETED",
      message:
        final.status === "COMPLETED"
          ? "Task completed and validated."
          : `Task ended in ${final.status}: ${final.reason}`,
      data: {
        id: task.id,
        status: updated.status,
        planNote,
        degradedPlan: degraded,
        steps: runResult.outcomes.map((o) => ({ stepKey: o.stepKey, status: o.status, error: o.error })),
        validation: final.validation,
      },
      meta: {},
      errors: final.status === "COMPLETED" ? [] : ["task_not_completed"],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    logger.error("grid.task.run_failed", { reference: task.reference, error: message });

    try {
      await db.gridTask.update({
        where: { id: task.id },
        data: { status: "FAILED", failureReason: message.slice(0, 4000), finishedAt: new Date() },
      });
    } catch (updateError) {
      // The task did not transition to FAILED. The response still reports the
      // failure, but the record may be stale — which the operator needs to know.
      logger.error("grid.task.fail_persist_failed", {
        reference: task.reference,
        error: updateError instanceof Error ? updateError.message : "unknown",
      });
    }

    return bad("The run failed.", 500, ["run_failed"]);
  }
}
