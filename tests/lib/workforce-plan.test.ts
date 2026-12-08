import { describe, expect, it } from "vitest";
import { parsePersistedWorkforcePlan, parseWorkforcePlanDraft } from "@/lib/agent/workforce-plan";

const validPlan = {
  summary: "Prepare a careful and measurable launch plan using only the supplied business facts.",
  tasks: [
    { agentId: "strategy", title: "Define launch strategy", brief: "Set positioning, audience assumptions, channels, risks, and owner approval checkpoints for a safe launch plan.", dependsOn: [] },
    { agentId: "content", title: "Draft launch content", brief: "Prepare a private launch content draft using supplied claims only, with unsupported claims clearly omitted.", dependsOn: ["strategy"] },
  ],
};

describe("AI Workforce plan validation", () => {
  it("accepts a fixed-roster plan with dependencies on earlier specialists", () => {
    expect(parseWorkforcePlanDraft(validPlan).tasks).toHaveLength(2);
  });

  it("rejects unknown specialists and duplicate specialists", () => {
    expect(() => parseWorkforcePlanDraft({ ...validPlan, tasks: [{ ...validPlan.tasks[0], agentId: "web-search" }, validPlan.tasks[1]] })).toThrow();
    expect(() => parseWorkforcePlanDraft({ ...validPlan, tasks: [validPlan.tasks[0], { ...validPlan.tasks[1], agentId: "strategy" }] })).toThrow();
  });

  it("rejects self, repeated, and forward dependencies", () => {
    expect(() => parseWorkforcePlanDraft({ ...validPlan, tasks: [{ ...validPlan.tasks[0], dependsOn: ["strategy"] }, validPlan.tasks[1]] })).toThrow();
    expect(() => parseWorkforcePlanDraft({ ...validPlan, tasks: [{ ...validPlan.tasks[0], dependsOn: ["content"] }, validPlan.tasks[1]] })).toThrow();
    expect(() => parseWorkforcePlanDraft({ ...validPlan, tasks: [validPlan.tasks[0], { ...validPlan.tasks[1], dependsOn: ["strategy", "strategy"] }] })).toThrow();
  });

  it("validates persisted task IDs and rejects duplicates", () => {
    const persisted = { ...validPlan, tasks: validPlan.tasks.map((task, index) => ({ ...task, taskId: `task-${index}` })) };
    expect(parsePersistedWorkforcePlan(JSON.stringify(persisted)).tasks[0].taskId).toBe("task-0");
    expect(() => parsePersistedWorkforcePlan(JSON.stringify({ ...persisted, tasks: persisted.tasks.map((task) => ({ ...task, taskId: "same" })) }))).toThrow();
    expect(() => parsePersistedWorkforcePlan("not-json")).toThrow();
  });
});
