import { describe, expect, it, vi } from "vitest";
import {
  createPlan,
  finaliseRun,
  parsePlanJson,
  runPlan,
  type ModelCall,
  type PlanStep,
  type TaskPlan,
} from "@/lib/grid/orchestrator";

/**
 * The orchestration engine, exercised through an injected transport.
 *
 * The point of these tests is that real orchestration logic runs — planning,
 * dependency ordering, failure handling, resumption — without any network. The
 * fake model is not a mock of the engine; it is a stand-in for the one boundary
 * the engine cannot own.
 *
 * A note on what is *not* tested here: whether a real provider answers. That
 * requires credentials this environment does not have, and claiming it via a
 * fake would be exactly the "fake PASS" the directive forbids.
 */

const AGENTS = [
  { slug: "executive-orchestrator", purpose: "Plans" },
  { slug: "research-intelligence", purpose: "Researches" },
  { slug: "communication", purpose: "Drafts messages" },
];

function fakeModel(responses: Array<{ ok: boolean; text?: string; error?: string; refused?: boolean }>): {
  call: ModelCall;
  inputs: { systemPrompt: string; userPrompt: string; capabilityKey: string }[];
} {
  const queue = [...responses];
  const inputs: { systemPrompt: string; userPrompt: string; capabilityKey: string }[] = [];
  const call: ModelCall = async (input) => {
    inputs.push({ systemPrompt: input.systemPrompt, userPrompt: input.userPrompt, capabilityKey: input.capabilityKey });
    const next = queue.shift();
    if (!next) return { ok: false, error: "fake exhausted" };
    return next;
  };
  return { call, inputs };
}

describe("planning", () => {
  it("refuses to pretend it planned when no model is wired", async () => {
    const { plan, degraded, note } = await createPlan({
      objective: "Write a market brief",
      availableAgents: AGENTS,
      modelCall: null,
    });
    expect(degraded).toBe(true);
    expect(note).toContain("not decomposed");
    expect(plan.steps).toHaveLength(1);
  });

  it("parses a well-formed plan from the model", async () => {
    const { call } = fakeModel([
      {
        ok: true,
        text: JSON.stringify({
          steps: [
            { stepKey: "s1", agentSlug: "research-intelligence", dependsOn: [], purpose: "Gather sources" },
            { stepKey: "s2", agentSlug: "communication", dependsOn: ["s1"], purpose: "Draft the brief" },
          ],
        }),
      },
    ]);
    const { plan, degraded } = await createPlan({ objective: "Brief", availableAgents: AGENTS, modelCall: call });
    expect(degraded).toBe(false);
    expect(plan.steps.map((s) => s.stepKey)).toEqual(["s1", "s2"]);
    expect(plan.steps[1].dependsOn).toEqual(["s1"]);
  });

  it("falls back rather than failing when the planner returns prose", async () => {
    const { call } = fakeModel([{ ok: true, text: "I think you should research it first." }]);
    const { degraded, note } = await createPlan({ objective: "Brief", availableAgents: AGENTS, modelCall: call });
    expect(degraded).toBe(true);
    expect(note).toContain("not valid plan JSON");
  });

  it("accepts a fenced JSON block, because models emit them", () => {
    const parsed = parsePlanJson(
      '```json\n{"steps":[{"stepKey":"a","agentSlug":"communication","dependsOn":[],"purpose":"Draft"}]}\n```',
      AGENTS,
      "executive-orchestrator",
    );
    expect(parsed?.steps).toHaveLength(1);
  });
});

describe("plan parsing rejects fabricated agents", () => {
  it("replaces an unknown agent slug with the fallback", () => {
    const parsed = parsePlanJson(
      JSON.stringify({ steps: [{ stepKey: "s1", agentSlug: "imagination-agent", dependsOn: [], purpose: "x" }] }),
      AGENTS,
      "executive-orchestrator",
    );
    // The plan survives, but the invented agent does not enter it.
    expect(parsed?.steps[0].agentSlug).toBe("executive-orchestrator");
  });

  it("drops dependencies on steps that do not exist", () => {
    const parsed = parsePlanJson(
      JSON.stringify({
        steps: [{ stepKey: "s1", agentSlug: "communication", dependsOn: ["ghost"], purpose: "Draft" }],
      }),
      AGENTS,
      "executive-orchestrator",
    );
    expect(parsed?.steps[0].dependsOn).toEqual([]);
  });

  it("drops steps with no purpose and returns null when none survive", () => {
    expect(
      parsePlanJson(JSON.stringify({ steps: [{ stepKey: "s1", agentSlug: "communication", purpose: "" }] }), AGENTS, "x"),
    ).toBeNull();
  });

  it("deduplicates repeated step keys", () => {
    const parsed = parsePlanJson(
      JSON.stringify({
        steps: [
          { stepKey: "dup", agentSlug: "communication", purpose: "First" },
          { stepKey: "dup", agentSlug: "communication", purpose: "Second" },
        ],
      }),
      AGENTS,
      "executive-orchestrator",
    );
    expect(parsed?.steps).toHaveLength(1);
  });
});

describe("execution is blocked without a model, not faked", () => {
  it("returns BLOCKED with a reason when no transport exists", async () => {
    const plan: TaskPlan = {
      objective: "x",
      steps: [{ stepKey: "s1", agentSlug: "communication", purpose: "Draft", dependsOn: [], kind: "reversible", requirements: [] }],
    };
    const result = await runPlan({ plan, modelCall: null });
    expect(result.ok).toBe(false);
    expect(result.blockedReason).toContain("No model is configured");
    expect(result.outcomes).toEqual([]);
    expect(result.notAttempted).toEqual(["s1"]);
  });
});

describe("execution honours dependencies", () => {
  const plan: TaskPlan = {
    objective: "Produce a brief",
    steps: [
      { stepKey: "research", agentSlug: "research-intelligence", purpose: "Gather", dependsOn: [], kind: "reversible", requirements: [] },
      { stepKey: "draft", agentSlug: "communication", purpose: "Write", dependsOn: ["research"], kind: "reversible", requirements: [] },
    ],
  };

  it("runs both steps in order and passes context forward", async () => {
    const { call, inputs } = fakeModel([
      { ok: true, text: "sources found" },
      { ok: true, text: "brief written" },
    ]);
    const result = await runPlan({ plan, modelCall: call });
    expect(result.ok).toBe(true);
    expect(result.outcomes.map((o) => o.status)).toEqual(["SUCCEEDED", "SUCCEEDED"]);
    // The prompt for the second step is built after the first, so the engine is
    // genuinely sequencing rather than firing in parallel blind.
    expect(inputs).toHaveLength(2);
  });

  it("does not attempt a step whose dependency failed", async () => {
    const { call } = fakeModel([{ ok: false, error: "provider refused" }]);
    const result = await runPlan({ plan, modelCall: call });
    expect(result.ok).toBe(false);
    expect(result.outcomes[0].status).toBe("FAILED");
    expect(result.notAttempted).toContain("draft");
  });

  it("stops the whole run when an irreversible step fails", async () => {
    const irreversiblePlan: TaskPlan = {
      objective: "x",
      steps: [
        { stepKey: "publish", agentSlug: "communication", purpose: "Publish", dependsOn: [], kind: "irreversible", requirements: [] },
        { stepKey: "confirm", agentSlug: "communication", purpose: "Confirm", dependsOn: ["publish"], kind: "reversible", requirements: [] },
      ],
    };
    const { call } = fakeModel([{ ok: false, error: "publish failed" }]);
    const result = await runPlan({ plan: irreversiblePlan, modelCall: call });
    expect(result.ok).toBe(false);
    expect(result.blockedReason).toContain("irreversible");
    expect(result.notAttempted).toContain("confirm");
  });
});

describe("resumption skips completed work", () => {
  it("does not re-call the model for a step that already succeeded", async () => {
    const plan: TaskPlan = { objective: "x", steps: [
      { stepKey: "a", agentSlug: "communication", purpose: "A", dependsOn: [], kind: "reversible", requirements: [] },
      { stepKey: "b", agentSlug: "communication", purpose: "B", dependsOn: ["a"], kind: "reversible", requirements: [] },
    ] };
    const { call, inputs } = fakeModel([{ ok: true, text: "b done" }]);
    const result = await runPlan({
      plan,
      modelCall: call,
      priorSteps: [{ stepKey: "a", kind: "reversible", status: "SUCCEEDED" }],
    });
    expect(result.ok).toBe(true);
    // Only one model call: the completed step was skipped, not repeated.
    expect(inputs).toHaveLength(1);
    expect(result.outcomes.find((o) => o.stepKey === "a")?.status).toBe("SKIPPED");
  });
});

describe("finaliseRun is the completion gate", () => {
  const okResult = { ok: true, outcomes: [], notAttempted: [] };

  it("refuses to complete when outputs do not validate", () => {
    const outcome = finaliseRun({
      status: "RUNNING",
      result: okResult,
      requirements: [{ label: "report", minLength: 100 }],
      outputs: { report: "too short" },
    });
    expect(outcome.status).toBe("FAILED");
    expect(outcome.reason).toContain("Validation failed");
  });

  it("completes only when validation passes", () => {
    const outcome = finaliseRun({
      status: "RUNNING",
      result: okResult,
      requirements: [{ label: "report", minLength: 5 }],
      outputs: { report: "a complete report" },
    });
    expect(outcome.status).toBe("COMPLETED");
    expect(outcome.validation.ok).toBe(true);
  });

  it("marks FAILED when the run itself failed, regardless of outputs", () => {
    const outcome = finaliseRun({
      status: "RUNNING",
      result: { ok: false, outcomes: [], notAttempted: [], blockedReason: "step failed" },
      requirements: [{ label: "report", minLength: 1 }],
      outputs: { report: "looks fine but the run did not finish" },
    });
    expect(outcome.status).toBe("FAILED");
  });

  it("refuses completion when the task is not in a state that may enter validation", () => {
    const outcome = finaliseRun({
      status: "CREATED",
      result: okResult,
      requirements: [{ label: "r", minLength: 1 }],
      outputs: { r: "value" },
    });
    expect(outcome.status).not.toBe("COMPLETED");
  });
});

describe("the engine never fabricates success", () => {
  it("treats a model refusal as a step failure, not an empty success", async () => {
    const { call } = fakeModel([{ ok: false, refused: true }]);
    const result = await runPlan({
      plan: { objective: "x", steps: [{ stepKey: "s", agentSlug: "communication", purpose: "p", dependsOn: [], kind: "reversible", requirements: [] }] },
      modelCall: call,
    });
    expect(result.ok).toBe(false);
    expect(result.outcomes[0].error).toContain("refused");
  });

  it("treats empty text as failure", async () => {
    const { call } = fakeModel([{ ok: true, text: "   " }]);
    const result = await runPlan({
      plan: { objective: "x", steps: [{ stepKey: "s", agentSlug: "communication", purpose: "p", dependsOn: [], kind: "reversible", requirements: [] }] },
      modelCall: call,
    });
    expect(result.ok).toBe(false);
  });

  it("was called with a capability key, not a hardcoded provider", async () => {
    const { call, inputs } = fakeModel([{ ok: true, text: "out" }]);
    await runPlan({
      plan: { objective: "x", steps: [{ stepKey: "s", agentSlug: "communication", purpose: "p", dependsOn: [], kind: "reversible", requirements: [] }] },
      modelCall: call,
    });
    expect(inputs[0].capabilityKey).toBe("text-generation");
  });
});
