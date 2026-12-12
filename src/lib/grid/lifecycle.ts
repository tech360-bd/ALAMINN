/**
 * Task lifecycle — the state machine, and the rules that make it mean something.
 *
 * The Grid's central claim is that a task becomes COMPLETED only when its
 * required outputs have been validated. That claim lives here, in a pure module
 * with no database and no network, so it can be tested exhaustively and cannot
 * be quietly loosened by a route handler.
 *
 * Two design choices are worth stating because both are load-bearing:
 *
 * 1. **Terminal states are truly terminal.** COMPLETED, FAILED, CANCELLED,
 *    BLOCKED and EXPIRED have no outgoing edges. A task that finished cannot be
 *    "reopened" by writing a different status; a new task is created instead. The
 *    alternative — editable history — makes every later claim about the task
 *    untrustworthy.
 *
 * 2. **Resumption is step-aware, not task-aware.** On resume we do not re-run the
 *    task from the beginning. We read the completed steps and skip them. This is
 *    the difference between a retry that is safe and a retry that emails a
 *    customer twice.
 */

export const TASK_STATUSES = [
  "CREATED",
  "PLANNED",
  "APPROVAL_REQUIRED",
  "QUEUED",
  "RUNNING",
  "VALIDATING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
  "BLOCKED",
  "EXPIRED",
  "NEEDS_HUMAN_REVIEW",
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

/** States from which nothing further happens. */
export const TERMINAL_STATUSES: readonly TaskStatus[] = [
  "COMPLETED",
  "FAILED",
  "CANCELLED",
  "BLOCKED",
  "EXPIRED",
];

export function isTerminal(status: string): boolean {
  return (TERMINAL_STATUSES as readonly string[]).includes(status);
}

export function isTaskStatus(value: string): value is TaskStatus {
  return (TASK_STATUSES as readonly string[]).includes(value);
}

/**
 * The permitted edges.
 *
 * Read this as the answer to "what may happen next". Everything not listed is
 * refused with a reason, which is more useful to a caller than a bare 409.
 */
const TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  CREATED: ["PLANNED", "CANCELLED", "BLOCKED"],
  PLANNED: ["APPROVAL_REQUIRED", "QUEUED", "CANCELLED", "BLOCKED", "EXPIRED"],
  APPROVAL_REQUIRED: ["QUEUED", "CANCELLED", "BLOCKED", "EXPIRED"],
  QUEUED: ["RUNNING", "CANCELLED", "BLOCKED", "EXPIRED"],
  // RUNNING may need a human, may fail, or may finish its work and move to
  // validation. It may not jump to COMPLETED — that is the whole point.
  RUNNING: ["VALIDATING", "FAILED", "BLOCKED", "NEEDS_HUMAN_REVIEW", "CANCELLED", "EXPIRED"],
  // Validation either passes (COMPLETED) or does not. A failed validation goes
  // back to FAILED or to a human, never silently to COMPLETED.
  VALIDATING: ["COMPLETED", "FAILED", "NEEDS_HUMAN_REVIEW", "BLOCKED", "EXPIRED"],
  NEEDS_HUMAN_REVIEW: ["QUEUED", "VALIDATING", "FAILED", "CANCELLED", "BLOCKED", "EXPIRED"],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
  BLOCKED: [],
  EXPIRED: [],
};

export function canTransitionTask(from: string, to: string): { ok: boolean; reason?: string } {
  if (!isTaskStatus(from) || !isTaskStatus(to)) {
    return { ok: false, reason: "Unrecognised task status." };
  }
  if (from === to) return { ok: true };
  if (TRANSITIONS[from].includes(to)) return { ok: true };

  // Give the interesting refusals their own explanation. A generic "not allowed"
  // would teach the operator nothing about why the machine is shaped this way.
  if (to === "COMPLETED" && from !== "VALIDATING") {
    return {
      ok: false,
      reason: "A task may only reach COMPLETED from VALIDATING. Returning a response is not finishing.",
    };
  }
  if (isTerminal(from)) {
    return { ok: false, reason: `${from} is terminal. Create a new task instead of reopening this one.` };
  }
  return { ok: false, reason: `Cannot move a task from ${from} to ${to}.` };
}

export function nextStatuses(from: string): readonly TaskStatus[] {
  if (!isTaskStatus(from)) return [];
  return TRANSITIONS[from];
}

// ─── Approval ───────────────────────────────────────────────────────────────

/**
 * Whether a task may leave APPROVAL_REQUIRED.
 *
 * An approval is a row, not a flag. `approvalRef` must identify a recorded
 * decision; a bare boolean would be forgeable by any writer and would lose the
 * "who, when, on what evidence" that makes an approval worth having.
 */
export function canQueueAfterApproval(task: {
  status: string;
  approvalRequired: boolean;
  approvalRef: string | null;
  approvedById: string | null;
  approvedAt: Date | string | null;
}): { ok: boolean; reason?: string } {
  if (!task.approvalRequired) {
    // No approval needed: the task should not have been parked here at all.
    return { ok: true, reason: "No approval required; task may queue directly." };
  }
  const missing: string[] = [];
  if (!task.approvalRef) missing.push("approvalRef");
  if (!task.approvedById) missing.push("approvedById");
  if (!task.approvedAt) missing.push("approvedAt");
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `Approval is required and the record is incomplete: ${missing.join(", ")}.`,
    };
  }
  return { ok: true };
}

// ─── Validation ─────────────────────────────────────────────────────────────

export type OutputRequirement = {
  /** Human name shown in the failure. */
  label: string;
  /** Minimum trimmed length, or null when only presence matters. */
  minLength?: number | null;
  /** Return true when the value satisfies the requirement. */
  validate?: (value: string) => boolean;
};

/**
 * Validate a task's produced outputs against its declared requirements.
 *
 * This is the gate that makes COMPLETED mean something. It returns *every*
 * unmet requirement rather than the first, because an operator fixing a task
 * wants the whole list, not one item per round trip.
 *
 * The function is intentionally unable to make network calls or read a database:
 * "validation" here means structural completeness of what was produced, not a
 * judge of quality. A separate evaluation step handles quality, and it is
 * allowed to fail without blocking completion of a structurally sound task.
 */
export function validateOutputs(
  outputs: Record<string, string | null | undefined>,
  requirements: readonly OutputRequirement[],
): { ok: boolean; unmet: string[]; notes: string[] } {
  const unmet: string[] = [];
  const notes: string[] = [];

  for (const requirement of requirements) {
    const raw = outputs[requirement.label];
    const value = typeof raw === "string" ? raw.trim() : "";

    if (value.length === 0) {
      unmet.push(`${requirement.label}: missing`);
      continue;
    }
    const min = requirement.minLength ?? null;
    if (min !== null && value.length < min) {
      unmet.push(`${requirement.label}: ${value.length} characters, needs at least ${min}`);
      continue;
    }
    if (requirement.validate && !requirement.validate(value)) {
      unmet.push(`${requirement.label}: did not pass its check`);
    }
  }

  if (unmet.length === 0 && requirements.length === 0) {
    // A task with no declared requirements cannot be validated. Saying so is
    // better than passing it, because a silent pass is a fabricated PASS.
    notes.push("No output requirements were declared; completion cannot be justified.");
    return { ok: false, unmet: ["no declared requirements"], notes };
  }

  return { ok: unmet.length === 0, unmet, notes };
}

// ─── Resumption ─────────────────────────────────────────────────────────────

export type StepRecord = {
  stepKey: string;
  kind: string;
  status: string;
};

/**
 * Which steps must run when a task resumes.
 *
 * The rule that matters: a step that is IRREVERSIBLE and already SUCCEEDED is
 * never re-run. Reversible steps may be re-run because doing so is safe by
 * definition; irreversible ones may not, because the cost of a duplicate is
 * external.
 *
 * A step that was RUNNING when the process died is ambiguous. We treat it as
 * `needsReview` rather than guessing: for a reversible step we re-run it, for an
 * irreversible one we stop and ask a human whether the external effect happened.
 * Guessing here is how systems send duplicate invoices.
 */
export function planResumption(steps: readonly StepRecord[]): {
  toRun: string[];
  skipped: string[];
  needsReview: string[];
} {
  const toRun: string[] = [];
  const skipped: string[] = [];
  const needsReview: string[] = [];

  for (const step of steps) {
    if (step.status === "SUCCEEDED") {
      skipped.push(step.stepKey);
      continue;
    }
    if (step.status === "RUNNING") {
      if (step.kind === "irreversible") {
        needsReview.push(step.stepKey);
      } else {
        toRun.push(step.stepKey);
      }
      continue;
    }
    // PENDING, FAILED, BLOCKED, SKIPPED all mean "not done".
    toRun.push(step.stepKey);
  }

  return { toRun, skipped, needsReview };
}

/** Whether a terminal task may be retried in place. It may not. */
export function assertResumable(status: string): { ok: boolean; reason?: string } {
  if (isTerminal(status)) {
    return {
      ok: false,
      reason: `${status} is terminal; resumption would rewrite history. Start a new task.`,
    };
  }
  return { ok: true };
}
