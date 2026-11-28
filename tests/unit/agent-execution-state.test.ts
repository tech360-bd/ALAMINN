import { describe, expect, it } from "vitest";
import {
  AgentExecutionTransitionConflictError,
  InvalidAgentExecutionTransitionError,
  transitionAgentExecution,
  type AgentExecutionStatus,
} from "@/lib/agent/execution-state";

describe("durable Agent execution state contract", () => {
  it("allows only the validated lifecycle and stamps terminal states", async () => {
    const persisted: Array<{ expected: string; next: string; finishedAt: Date | null }> = [];
    let state: AgentExecutionStatus = "accepted";
    const persist = async (input: { expected: AgentExecutionStatus; next: AgentExecutionStatus; finishedAt: Date | null }) => {
      if (state !== input.expected) return 0;
      state = input.next;
      persisted.push(input);
      return 1;
    };
    for (const next of ["validated", "running", "succeeded"] as const) {
      await transitionAgentExecution({ executionId: "e-1", from: state, to: next, persist });
    }
    expect(state).toBe("succeeded");
    expect(persisted.at(-1)?.finishedAt).toBeInstanceOf(Date);
  });

  it("rejects skipped, reopened, and terminal state changes", async () => {
    const persist = async () => 1;
    await expect(transitionAgentExecution({ executionId: "e-1", from: "accepted", to: "running", persist }))
      .rejects.toBeInstanceOf(InvalidAgentExecutionTransitionError);
    await expect(transitionAgentExecution({ executionId: "e-1", from: "succeeded", to: "running", persist }))
      .rejects.toBeInstanceOf(InvalidAgentExecutionTransitionError);
    await expect(transitionAgentExecution({ executionId: "e-1", from: "running", to: "accepted", persist }))
      .rejects.toBeInstanceOf(InvalidAgentExecutionTransitionError);
  });

  it("fails closed when compare-and-set finds a stale execution status", async () => {
    await expect(transitionAgentExecution({
      executionId: "e-2",
      from: "running",
      to: "failed",
      persist: async () => 0,
    })).rejects.toBeInstanceOf(AgentExecutionTransitionConflictError);
  });
});
