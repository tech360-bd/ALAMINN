export const AGENT_EXECUTION_STATUSES = [
  "accepted",
  "validated",
  "running",
  "succeeded",
  "failed",
  "cancelled",
] as const;

export type AgentExecutionStatus = (typeof AGENT_EXECUTION_STATUSES)[number];

export function isAgentExecutionStatus(value: unknown): value is AgentExecutionStatus {
  return typeof value === "string" && (AGENT_EXECUTION_STATUSES as readonly string[]).includes(value);
}

export type AgentExecutionOutcome = {
  providerUsed?: string | null;
  modelUsed?: string | null;
  errorCode?: string | null;
};

const ALLOWED_TRANSITIONS: Record<AgentExecutionStatus, readonly AgentExecutionStatus[]> = {
  accepted: ["validated", "failed"],
  validated: ["running", "failed"],
  running: ["succeeded", "failed", "cancelled"],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export class InvalidAgentExecutionTransitionError extends Error {
  constructor(readonly from: AgentExecutionStatus, readonly to: AgentExecutionStatus) {
    super(`Invalid Agent execution transition: ${from} -> ${to}`);
    this.name = "InvalidAgentExecutionTransitionError";
  }
}

export class AgentExecutionTransitionConflictError extends Error {
  constructor(readonly executionId: string, readonly expected: AgentExecutionStatus) {
    super("Agent execution changed concurrently; transition was not applied");
    this.name = "AgentExecutionTransitionConflictError";
  }
}

export type PersistAgentExecutionTransition = (input: {
  executionId: string;
  expected: AgentExecutionStatus;
  next: AgentExecutionStatus;
  updatedAt: Date;
  finishedAt: Date | null;
  outcome: AgentExecutionOutcome;
}) => Promise<number>;

/**
 * Validate a finite-state transition and persist it with compare-and-set.
 * Implementations must update only where id AND expected status still match.
 */
export async function transitionAgentExecution(input: {
  executionId: string;
  from: AgentExecutionStatus;
  to: AgentExecutionStatus;
  outcome?: AgentExecutionOutcome;
  now?: Date;
  persist: PersistAgentExecutionTransition;
}): Promise<void> {
  if (!input.executionId.trim()) throw new Error("Agent execution id is required");
  if (!ALLOWED_TRANSITIONS[input.from].includes(input.to)) {
    throw new InvalidAgentExecutionTransitionError(input.from, input.to);
  }
  const now = input.now ?? new Date();
  const terminal = ALLOWED_TRANSITIONS[input.to].length === 0;
  const count = await input.persist({
    executionId: input.executionId,
    expected: input.from,
    next: input.to,
    updatedAt: now,
    finishedAt: terminal ? now : null,
    outcome: input.outcome ?? {},
  });
  if (count !== 1) throw new AgentExecutionTransitionConflictError(input.executionId, input.from);
}
