/**
 * The orchestration engine.
 *
 * This is the part that actually runs work rather than describing it. It is
 * written against a *narrow* dependency — a `ModelCall` function — rather than
 * against the provider router directly. That choice is the difference between a
 * system that can be tested and one that cannot:
 *
 *   · in production the caller passes the real router;
 *   · in tests the harness passes a fake that records calls and returns chosen
 *     responses, so every branch (success, refusal, timeout, malformed output)
 *     is exercised without a network.
 *
 * Nothing here claims a model was reached. If no model call is wired, the engine
 * returns BLOCKED with that reason. A missing dependency surfaces as a refusal,
 * never as a green tick.
 *
 * Scope note: this engine performs decomposition, sequencing and validation. It
 * does NOT execute arbitrary code — that belongs to the sandbox module, which is
 * gated on a host capability this environment does not have (see sandbox.ts).
 */

import {
  canTransitionTask,
  planResumption,
  type StepRecord,
  type TaskStatus,
  validateOutputs,
  type OutputRequirement,
} from "./lifecycle";

export type ModelCallResult = {
  ok: boolean;
  text?: string;
  error?: string;
  /** Which provider actually answered, if one did. Null when none did. */
  providerId?: string | null;
  model?: string | null;
  /** Refusals are distinct from failures: a refusal is a decision, not a bug. */
  refused?: boolean;
};

/**
 * The single dependency the engine needs from the outside world.
 *
 * `signal` exists so a cancelled task stops the in-flight call rather than
 * merely ignoring its result — important because a model call costs quota even
 * when its output is discarded.
 */
export type ModelCall = (input: {
  systemPrompt: string;
  userPrompt: string;
  capabilityKey: string;
  signal?: AbortSignal;
}) => Promise<ModelCallResult>;

export type PlanStep = {
  stepKey: string;
  /** Which specialist agent should do this step. */
  agentSlug: string;
  /** Steps that must succeed first. */
  dependsOn: string[];
  /** What the step is for, in one line. */
  purpose: string;
  /** reversible | irreversible — drives resumption behaviour. */
  kind: "reversible" | "irreversible";
  /** What this step must produce. Empty means "text only". */
  requirements: OutputRequirement[];
};

export type TaskPlan = {
  objective: string;
  steps: PlanStep[];
};

// ─── Planning ───────────────────────────────────────────────────────────────

/**
 * Decompose an objective into steps, using the model if one is available.
 *
 * The fallback matters: when no model is wired, we do not fabricate a plan. We
 * return a single-step plan marked as a degraded decomposition, and the task
 * records that its plan was not model-assisted. An operator reading the task
 * then knows exactly how much thought went into it.
 */
export async function createPlan(input: {
  objective: string;
  availableAgents: readonly { slug: string; purpose: string }[];
  modelCall?: ModelCall | null;
  signal?: AbortSignal;
}): Promise<{ plan: TaskPlan; degraded: boolean; note: string }> {
  const fallbackAgent = input.availableAgents[0]?.slug ?? "orchestrator";

  if (!input.modelCall) {
    return {
      plan: {
        objective: input.objective,
        steps: [
          {
            stepKey: "step-1",
            agentSlug: fallbackAgent,
            dependsOn: [],
            purpose: input.objective,
            kind: "reversible",
            requirements: [],
          },
        ],
      },
      degraded: true,
      note: "No model is configured, so the objective was not decomposed. A single step was created and will not be marked validated.",
    };
  }

  const agentList = input.availableAgents
    .map((a) => `- ${a.slug}: ${a.purpose}`)
    .join("\n");

  const result = await input.modelCall({
    systemPrompt:
      "You are a task planner. Reply with JSON only, no prose. Shape: " +
      '{"steps":[{"stepKey":"step-1","agentSlug":"<slug>","dependsOn":[],"purpose":"..."}]}. ' +
      "Use only the agent slugs listed. Keep to at most 6 steps. Never invent an agent.",
    userPrompt: `Objective: ${input.objective}\n\nAvailable agents:\n${agentList}`,
    capabilityKey: "text-generation",
    ...(input.signal ? { signal: input.signal } : {}),
  });

  if (!result.ok || !result.text) {
    return {
      plan: {
        objective: input.objective,
        steps: [
          {
            stepKey: "step-1",
            agentSlug: fallbackAgent,
            dependsOn: [],
            purpose: input.objective,
            kind: "reversible",
            requirements: [],
          },
        ],
      },
      degraded: true,
      note: `Planner model did not return a usable plan (${result.error ?? "no output"}). A single step was created.`,
    };
  }

  const parsed = parsePlanJson(result.text, input.availableAgents, fallbackAgent);
  if (!parsed) {
    return {
      plan: {
        objective: input.objective,
        steps: [
          {
            stepKey: "step-1",
            agentSlug: fallbackAgent,
            dependsOn: [],
            purpose: input.objective,
            kind: "reversible",
            requirements: [],
          },
        ],
      },
      degraded: true,
      note: "Planner output was not valid plan JSON. A single step was created and the raw output discarded.",
    };
  }

  return { plan: parsed, degraded: false, note: `Planned ${parsed.steps.length} step(s) with a model.` };
}

/**
 * Parse planner output defensively.
 *
 * The model is untrusted input. Every field is validated: an unknown agent slug
 * is dropped rather than accepted (a plan naming an agent that does not exist
 * would fail at execution with a confusing error), dependencies are filtered to
 * steps that exist, and a plan with no valid steps returns null.
 */
export function parsePlanJson(
  raw: string,
  availableAgents: readonly { slug: string }[],
  fallbackAgent: string,
): TaskPlan | null {
  let text = raw.trim();
  // Tolerate a fenced block; models produce them constantly.
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  // And tolerate leading prose before the first brace.
  const start = text.indexOf("{");
  if (start > 0) text = text.slice(start);

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const stepsRaw = (parsed as { steps?: unknown }).steps;
  if (!Array.isArray(stepsRaw)) return null;

  const validSlugs = new Set(availableAgents.map((a) => a.slug));
  const steps: PlanStep[] = [];
  const seenKeys = new Set<string>();

  for (const [index, item] of stepsRaw.entries()) {
    if (typeof item !== "object" || item === null) continue;
    const obj = item as Record<string, unknown>;
    const stepKey = typeof obj.stepKey === "string" && obj.stepKey.trim() ? obj.stepKey.trim() : `step-${index + 1}`;
    if (seenKeys.has(stepKey)) continue;
    seenKeys.add(stepKey);

    const agentSlug =
      typeof obj.agentSlug === "string" && validSlugs.has(obj.agentSlug) ? obj.agentSlug : fallbackAgent;
    const purpose = typeof obj.purpose === "string" && obj.purpose.trim() ? obj.purpose.trim() : "";
    if (!purpose) continue;

    const dependsOn = Array.isArray(obj.dependsOn)
      ? obj.dependsOn.filter((d): d is string => typeof d === "string" && seenKeys.has(d))
      : [];

    steps.push({
      stepKey,
      agentSlug,
      dependsOn,
      purpose,
      kind: obj.kind === "irreversible" ? "irreversible" : "reversible",
      requirements: [],
    });
  }

  if (steps.length === 0) return null;
  return { objective: "", steps };
}

// ─── Execution ──────────────────────────────────────────────────────────────

export type StepOutcome = {
  stepKey: string;
  status: "SUCCEEDED" | "FAILED" | "SKIPPED" | "BLOCKED";
  output?: string;
  error?: string;
};

export type RunResult = {
  ok: boolean;
  outcomes: StepOutcome[];
  /** Set when the run stopped for a reason other than a step failing. */
  blockedReason?: string;
  /** Steps not attempted because a dependency failed. */
  notAttempted: string[];
};

/**
 * Run a plan's steps in dependency order.
 *
 * Two behaviours worth noting:
 *
 *   · **Dependencies are honoured, not assumed.** A step whose dependency did not
 *     succeed is not attempted; it is reported as notAttempted so the caller can
 *     distinguish "never ran" from "ran and failed".
 *
 *   · **An irreversible step is never retried automatically.** If it fails we
 *     stop the run. Retrying an irreversible action on failure is how systems
 *     duplicate side effects; the operator decides, not the loop.
 */
export async function runPlan(input: {
  plan: TaskPlan;
  /** Previously completed steps, so a resume does not repeat them. */
  priorSteps?: readonly StepRecord[];
  modelCall?: ModelCall | null;
  /** Optional per-step prompt builder; defaults to purpose + objective. */
  buildStepPrompt?: (step: PlanStep, previous: Record<string, string>) => string;
  signal?: AbortSignal;
  maxSteps?: number;
}): Promise<RunResult> {
  if (!input.modelCall) {
    return {
      ok: false,
      outcomes: [],
      blockedReason:
        "No model is configured. Execution requires a provider that is both configured and tested; none is.",
      notAttempted: input.plan.steps.map((s) => s.stepKey),
    };
  }

  const { skipped } = planResumption(
    (input.priorSteps ?? []).map((s) => ({ stepKey: s.stepKey, kind: s.kind, status: s.status })),
  );
  const skipSet = new Set(skipped);

  const outcomes: StepOutcome[] = [];
  const completedOutputs: Record<string, string> = {};
  const succeeded = new Set<string>(skipSet);
  const notAttempted: string[] = [];
  const maxSteps = input.maxSteps ?? 12;
  let executed = 0;

  for (const step of input.plan.steps) {
    if (skipSet.has(step.stepKey)) {
      outcomes.push({ stepKey: step.stepKey, status: "SKIPPED", output: "already succeeded on a previous attempt" });
      continue;
    }
    const unmetDeps = step.dependsOn.filter((d) => !succeeded.has(d));
    if (unmetDeps.length > 0) {
      notAttempted.push(step.stepKey);
      outcomes.push({
        stepKey: step.stepKey,
        status: "BLOCKED",
        error: `dependency not satisfied: ${unmetDeps.join(", ")}`,
      });
      continue;
    }
    if (executed >= maxSteps) {
      notAttempted.push(step.stepKey);
      outcomes.push({ stepKey: step.stepKey, status: "BLOCKED", error: "step budget exhausted for this run" });
      continue;
    }
    executed += 1;

    const prompt =
      input.buildStepPrompt?.(step, completedOutputs) ??
      `Objective: ${input.plan.objective}\nYour step: ${step.purpose}\n` +
        `Produce the output for this step only.`;

    const result = await input.modelCall({
      systemPrompt:
        "You are one specialist in a supervised team. Do only your assigned step. " +
        "Do not claim to have taken external actions. If you cannot complete the step, say why plainly.",
      userPrompt: prompt,
      capabilityKey: "text-generation",
      ...(input.signal ? { signal: input.signal } : {}),
    });

    if (!result.ok || !result.text?.trim()) {
      outcomes.push({
        stepKey: step.stepKey,
        status: "FAILED",
        error: result.error ?? (result.refused ? "model refused" : "empty output"),
      });
      // An irreversible step that failed stops the run. A reversible one also
      // stops, because later steps may depend on it implicitly through context.
      return {
        ok: false,
        outcomes,
        blockedReason:
          step.kind === "irreversible"
            ? "An irreversible step failed. The run stopped rather than retry, to avoid repeating an external effect."
            : "A step failed. Remaining steps were not attempted.",
        notAttempted: input.plan.steps
          .filter((s) => !outcomes.some((o) => o.stepKey === s.stepKey))
          .map((s) => s.stepKey),
      };
    }

    const output = result.text.trim();
    completedOutputs[step.stepKey] = output;
    succeeded.add(step.stepKey);
    outcomes.push({ stepKey: step.stepKey, status: "SUCCEEDED", output });
  }

  const allSucceeded = input.plan.steps.every((s) => succeeded.has(s.stepKey));
  return {
    ok: allSucceeded,
    outcomes,
    notAttempted,
    ...(allSucceeded
      ? {}
      : { blockedReason: "One or more steps did not succeed, so the task cannot be validated." }),
  };
}

// ─── Completion ─────────────────────────────────────────────────────────────

/**
 * Decide whether a run may complete, and move the status honestly.
 *
 * This is the function that enforces "a task must never become COMPLETED merely
 * because an agent returned a response". It validates outputs first, and only
 * returns COMPLETED when a legal transition to VALIDATING and then COMPLETED
 * both exist.
 */
export function finaliseRun(input: {
  status: TaskStatus;
  result: RunResult;
  requirements: readonly OutputRequirement[];
  outputs: Record<string, string | null | undefined>;
}): { status: TaskStatus; reason: string; validation: { ok: boolean; unmet: string[] } } {
  if (!input.result.ok) {
    return {
      status: "FAILED",
      reason: input.result.blockedReason ?? "The run did not complete successfully.",
      validation: { ok: false, unmet: [] },
    };
  }

  const validation = validateOutputs(input.outputs, input.requirements);

  // Move through VALIDATING so the audit trail shows validation happened, even
  // when it fails. A direct RUNNING → COMPLETED would hide that step entirely.
  // A caller already in VALIDATING needs no transition; one that cannot enter it
  // (e.g. still QUEUED) is held where it is rather than advanced.
  if (input.status !== "VALIDATING") {
    const toValidating = canTransitionTask(input.status, "VALIDATING");
    if (!toValidating.ok) {
      return {
        status: input.status,
        reason: toValidating.reason ?? "Cannot enter validation from the current state.",
        validation: { ok: validation.ok, unmet: validation.unmet },
      };
    }
  }

  if (!validation.ok) {
    return {
      status: "FAILED",
      reason: `Validation failed: ${validation.unmet.join("; ")}`,
      validation: { ok: false, unmet: validation.unmet },
    };
  }

  const toCompleted = canTransitionTask("VALIDATING", "COMPLETED");
  if (!toCompleted.ok) {
    return {
      status: "NEEDS_HUMAN_REVIEW",
      reason: toCompleted.reason ?? "Validation passed but completion was not permitted.",
      validation: { ok: true, unmet: [] },
    };
  }

  return { status: "COMPLETED", reason: "All steps succeeded and outputs passed validation.", validation: { ok: true, unmet: [] } };
}
