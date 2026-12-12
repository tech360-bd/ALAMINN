import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  WORKFORCE_REGISTRY,
  WORKFORCE_SPECIALISTS,
  WORKFORCE_DOMAINS,
  WORKFORCE_AGENT_IDS,
  assertWorkforceRegistry,
  getWorkforceAgent,
} from "@/lib/agent/workforce-registry";
import { parseWorkforcePlanDraft, parsePersistedWorkforcePlan } from "@/lib/agent/workforce-plan";

const ROOT = process.cwd();

describe("AI Workforce registry", () => {
  it("contains exactly 25 agents across the six domains", () => {
    assertWorkforceRegistry();
    expect(WORKFORCE_REGISTRY).toHaveLength(25);
    const domains = new Set(WORKFORCE_REGISTRY.map((agent) => agent.domain));
    expect([...domains].sort()).toEqual([...WORKFORCE_DOMAINS].sort());
    expect(new Set(WORKFORCE_AGENT_IDS).size).toBe(25);
  });

  it("keeps every historic id resolvable for persisted plans", () => {
    for (const id of ["strategy", "research", "seo", "content", "social", "email", "crm", "analytics", "qa"]) {
      expect(getWorkforceAgent(id)?.id).toBe(id);
      expect(WORKFORCE_SPECIALISTS[id].workflow).toMatch(/^growth-/);
    }
  });

  it("declares a responsibility, boundary and approval gate for every agent", () => {
    for (const agent of WORKFORCE_REGISTRY) {
      expect(agent.responsibility.length).toBeGreaterThan(10);
      expect(agent.permissionBoundary.length).toBeGreaterThan(10);
      expect(agent.knowledgeScope.length).toBeGreaterThan(10);
      expect(agent.tools.length).toBeGreaterThan(0);
      expect(agent.approvalRequired).toBe(true);
      expect(agent.workflow).toMatch(/^growth-[a-z0-9-]+$/);
    }
  });

  it("has a draft prompt for every workflow key", () => {
    const source = readFileSync(join(ROOT, "src/lib/ai/workflow-executor.ts"), "utf8");
    const promptKeys = new Set([...source.matchAll(/"(growth-[a-z0-9-]+)"\s*:/g)].map((match) => match[1]));
    const workflows = WORKFORCE_REGISTRY.map((agent) => agent.workflow);
    for (const workflow of workflows) {
      expect(promptKeys.has(workflow), `missing WORKFLOW_PROMPTS entry for ${workflow}`).toBe(true);
    }
    // No orphan growth-* prompts without a registry agent.
    for (const key of promptKeys) {
      expect(workflows).toContain(key);
    }
  });

  it("plan parsing accepts the new specialist ids", () => {
    const plan = {
      summary: "Prepare a readiness plan across decision, communications and research.",
      tasks: [
        { agentId: "chief-of-staff", title: "Draft executive decision packet", brief: "Summarize the situation and the decision required using only supplied facts.", dependsOn: [] },
        { agentId: "competitive-intel", title: "Draft competitive brief", brief: "Summarize supplied competitive evidence and flag anything unverifiable.", dependsOn: ["chief-of-staff"] },
      ],
    };
    const parsed = parseWorkforcePlanDraft(plan);
    expect(parsed.tasks.map((task) => task.agentId)).toEqual(["chief-of-staff", "competitive-intel"]);

    const persisted = {
      ...plan,
      tasks: plan.tasks.map((task, index) => ({ ...task, taskId: `task-${index}` })),
    };
    expect(parsePersistedWorkforcePlan(JSON.stringify(persisted)).tasks[1].agentId).toBe("competitive-intel");
  });

  it("plan parsing rejects specialist ids outside the 25-agent roster", () => {
    const plan = {
      summary: "Validate that the fixed roster is enforced for plan creation.",
      tasks: [
        { agentId: "not-a-real-specialist", title: "Do something", brief: "This brief is long enough to pass validation.", dependsOn: [] },
        { agentId: "seo", title: "Second task", brief: "This brief is long enough to pass validation.", dependsOn: [] },
      ],
    };
    expect(() => parseWorkforcePlanDraft(plan)).toThrow();
  });
});
