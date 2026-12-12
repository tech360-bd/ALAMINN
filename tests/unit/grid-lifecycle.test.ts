import { describe, expect, it } from "vitest";
import {
  TASK_STATUSES,
  TERMINAL_STATUSES,
  assertResumable,
  canQueueAfterApproval,
  canTransitionTask,
  isTerminal,
  isTaskStatus,
  nextStatuses,
  planResumption,
  validateOutputs,
} from "@/lib/grid/lifecycle";

/**
 * The task state machine.
 *
 * The single most important assertion in this file is that RUNNING cannot reach
 * COMPLETED. Everything else supports it: if a task could jump from "an agent
 * replied" to "done", the whole claim of validated completion collapses.
 */

describe("happy path", () => {
  it("walks CREATED → … → COMPLETED one rung at a time", () => {
    const path = [
      "CREATED",
      "PLANNED",
      "APPROVAL_REQUIRED",
      "QUEUED",
      "RUNNING",
      "VALIDATING",
      "COMPLETED",
    ] as const;

    for (let i = 1; i < path.length; i += 1) {
      const result = canTransitionTask(path[i - 1], path[i]);
      expect(result.ok, `${path[i - 1]} → ${path[i]}: ${result.reason}`).toBe(true);
    }
  });

  it("skips approval when approval is not required", () => {
    expect(canTransitionTask("PLANNED", "QUEUED").ok).toBe(true);
  });
});

describe("the completion gate", () => {
  it("refuses RUNNING → COMPLETED and says why", () => {
    const result = canTransitionTask("RUNNING", "COMPLETED");
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("VALIDATING");
    // The message must not be a generic refusal; it states the rule.
    expect(result.reason?.toLowerCase()).toContain("response is not finishing");
  });

  it("refuses every shortcut into COMPLETED except from VALIDATING", () => {
    for (const from of TASK_STATUSES) {
      // A same-state write is an idempotent no-op, not a shortcut.
      if (from === "VALIDATING" || from === "COMPLETED") continue;
      expect(canTransitionTask(from, "COMPLETED").ok, `${from} → COMPLETED must be refused`).toBe(false);
    }
  });
});

describe("terminal states are terminal", () => {
  it("has no outgoing edges", () => {
    for (const terminal of TERMINAL_STATUSES) {
      for (const to of TASK_STATUSES) {
        if (to === terminal) continue;
        const result = canTransitionTask(terminal, to);
        expect(result.ok, `${terminal} → ${to} must be refused`).toBe(false);
      }
    }
  });

  it("explains that reopening requires a new task", () => {
    const result = canTransitionTask("COMPLETED", "RUNNING");
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("terminal");
  });

  it("cannot resume a terminal task", () => {
    expect(assertResumable("COMPLETED").ok).toBe(false);
    expect(assertResumable("FAILED").ok).toBe(false);
    expect(assertResumable("RUNNING").ok).toBe(true);
  });
});

describe("failures reach the right exit", () => {
  it("allows RUNNING → FAILED, BLOCKED, EXPIRED, NEEDS_HUMAN_REVIEW", () => {
    for (const exit of ["FAILED", "BLOCKED", "EXPIRED", "NEEDS_HUMAN_REVIEW", "CANCELLED"] as const) {
      expect(canTransitionTask("RUNNING", exit).ok, `RUNNING → ${exit}`).toBe(true);
    }
  });

  it("lets validation fail without pretending success", () => {
    expect(canTransitionTask("VALIDATING", "FAILED").ok).toBe(true);
    expect(canTransitionTask("VALIDATING", "NEEDS_HUMAN_REVIEW").ok).toBe(true);
  });

  it("rejects unknown status strings instead of guessing", () => {
    expect(isTaskStatus("DONE")).toBe(false);
    expect(canTransitionTask("RUNNING", "DONE").ok).toBe(false);
    expect(nextStatuses("DONE")).toEqual([]);
  });
});

describe("approval is a record, not a flag", () => {
  it("refuses to queue when the approval record is incomplete", () => {
    const incomplete = canQueueAfterApproval({
      status: "APPROVAL_REQUIRED",
      approvalRequired: true,
      approvalRef: null,
      approvedById: null,
      approvedAt: null,
    });
    expect(incomplete.ok).toBe(false);
    expect(incomplete.reason).toContain("approvalRef");
    expect(incomplete.reason).toContain("approvedById");
  });

  it("refuses when only some of the record is present", () => {
    const partial = canQueueAfterApproval({
      status: "APPROVAL_REQUIRED",
      approvalRequired: true,
      approvalRef: "approval-123",
      approvedById: null,
      approvedAt: new Date(),
    });
    expect(partial.ok).toBe(false);
    // Names exactly what is missing, so the operator can fix it.
    expect(partial.reason).toContain("approvedById");
    expect(partial.reason).not.toContain("approvalRef");
  });

  it("allows queueing once the record is complete", () => {
    expect(
      canQueueAfterApproval({
        status: "APPROVAL_REQUIRED",
        approvalRequired: true,
        approvalRef: "approval-123",
        approvedById: "user-1",
        approvedAt: new Date(),
      }).ok,
    ).toBe(true);
  });
});

describe("output validation", () => {
  it("passes when every requirement is met", () => {
    const result = validateOutputs({ report: "A sufficiently long report body." }, [
      { label: "report", minLength: 10 },
    ]);
    expect(result.ok).toBe(true);
    expect(result.unmet).toEqual([]);
  });

  it("reports every unmet requirement, not just the first", () => {
    const result = validateOutputs({ report: "", summary: "short" }, [
      { label: "report", minLength: 10 },
      { label: "summary", minLength: 50 },
      { label: "sources", minLength: 1 },
    ]);
    expect(result.ok).toBe(false);
    expect(result.unmet).toHaveLength(3);
  });

  it("refuses to validate a task with no declared requirements", () => {
    // A silent pass here would be a fabricated PASS.
    const result = validateOutputs({ anything: "text" }, []);
    expect(result.ok).toBe(false);
    expect(result.notes.join(" ")).toContain("cannot be justified");
  });

  it("applies a custom validator", () => {
    const result = validateOutputs({ json: "not json" }, [
      {
        label: "json",
        validate: (v) => {
          try {
            JSON.parse(v);
            return true;
          } catch {
            return false;
          }
        },
      },
    ]);
    expect(result.ok).toBe(false);
    expect(result.unmet[0]).toContain("did not pass its check");
  });

  it("treats whitespace-only output as missing", () => {
    const result = validateOutputs({ report: "   \n\t " }, [{ label: "report", minLength: 1 }]);
    expect(result.ok).toBe(false);
  });
});

describe("resumption does not repeat irreversible work", () => {
  it("skips succeeded steps and runs the rest", () => {
    const plan = planResumption([
      { stepKey: "a", kind: "reversible", status: "SUCCEEDED" },
      { stepKey: "b", kind: "reversible", status: "PENDING" },
      { stepKey: "c", kind: "reversible", status: "PENDING" },
    ]);
    expect(plan.skipped).toEqual(["a"]);
    expect(plan.toRun).toEqual(["b", "c"]);
    expect(plan.needsReview).toEqual([]);
  });

  it("never re-runs a succeeded irreversible step", () => {
    // The duplicate-email scenario: this is the assertion that prevents it.
    const plan = planResumption([{ stepKey: "send-email", kind: "irreversible", status: "SUCCEEDED" }]);
    expect(plan.skipped).toContain("send-email");
    expect(plan.toRun).not.toContain("send-email");
  });

  it("asks a human about an interrupted irreversible step rather than guessing", () => {
    const plan = planResumption([{ stepKey: "publish", kind: "irreversible", status: "RUNNING" }]);
    expect(plan.needsReview).toEqual(["publish"]);
    expect(plan.toRun).not.toContain("publish");
  });

  it("re-runs an interrupted reversible step, because that is safe", () => {
    const plan = planResumption([{ stepKey: "draft", kind: "reversible", status: "RUNNING" }]);
    expect(plan.toRun).toEqual(["draft"]);
    expect(plan.needsReview).toEqual([]);
  });

  it("re-runs a failed step", () => {
    const plan = planResumption([{ stepKey: "x", kind: "reversible", status: "FAILED" }]);
    expect(plan.toRun).toEqual(["x"]);
  });
});

describe("the status vocabulary is complete", () => {
  it("contains every status the directive names", () => {
    for (const status of [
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
    ]) {
      expect(isTaskStatus(status), status).toBe(true);
    }
  });

  it("treats isTerminal consistently with the transition table", () => {
    for (const status of TASK_STATUSES) {
      const edges = nextStatuses(status);
      expect(isTerminal(status) === (edges.length === 0), `${status} terminal/edge mismatch`).toBe(true);
    }
  });
});
