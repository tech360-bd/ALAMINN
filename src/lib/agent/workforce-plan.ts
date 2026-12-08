import { z } from "zod";

export const WORKFORCE_SPECIALISTS = {
  strategy: { name: "Marketing Strategy", workflow: "growth-marketing-strategy" },
  research: { name: "Market & Competitor Research", workflow: "growth-market-research" },
  seo: { name: "SEO Content", workflow: "growth-seo-content" },
  content: { name: "Content Production", workflow: "growth-content-production" },
  social: { name: "Social Media", workflow: "growth-social-campaign" },
  email: { name: "Email Marketing", workflow: "growth-email-campaign" },
  crm: { name: "CRM & Sales", workflow: "growth-crm-journey" },
  analytics: { name: "Analytics & Measurement", workflow: "growth-analytics-plan" },
  qa: { name: "Quality Assurance", workflow: "growth-quality-review" },
} as const;
export type WorkforceSpecialistId = keyof typeof WORKFORCE_SPECIALISTS;

const agentIdSchema = z.enum(Object.keys(WORKFORCE_SPECIALISTS) as [WorkforceSpecialistId, ...WorkforceSpecialistId[]]);
const taskSchema = z.object({
  agentId: agentIdSchema,
  title: z.string().trim().min(6).max(160),
  brief: z.string().trim().min(30).max(2400),
  dependsOn: z.array(agentIdSchema).max(8).default([]),
}).strict();
const generatedSchema = z.object({
  summary: z.string().trim().min(20).max(1500),
  tasks: z.array(taskSchema).min(2).max(8),
}).strict();

export type WorkforcePlanDraft = z.infer<typeof generatedSchema>;

/** Validate AI-created task decomposition against the fixed specialist registry and topological ordering. */
export function parseWorkforcePlanDraft(value: unknown): WorkforcePlanDraft {
  const parsed = generatedSchema.parse(value);
  const taskIds = new Set<WorkforceSpecialistId>();
  for (const [index, task] of parsed.tasks.entries()) {
    if (taskIds.has(task.agentId)) throw new Error("Each specialist may appear at most once in a plan.");
    taskIds.add(task.agentId);
    if (new Set(task.dependsOn).size !== task.dependsOn.length) throw new Error("A task cannot repeat the same dependency.");
    if (task.dependsOn.includes(task.agentId)) throw new Error("A task cannot depend on itself.");
    for (const dependency of task.dependsOn) {
      if (!parsed.tasks.slice(0, index).some((candidate) => candidate.agentId === dependency)) {
        throw new Error("Plan dependencies must refer to an earlier task in the plan.");
      }
    }
  }
  return parsed;
}

export interface PersistedWorkforcePlan extends WorkforcePlanDraft {
  tasks: Array<WorkforcePlanDraft["tasks"][number] & { taskId: string }>;
}

export function parsePersistedWorkforcePlan(raw: string): PersistedWorkforcePlan {
  const value: unknown = JSON.parse(raw);
  const schema = generatedSchema.extend({ tasks: z.array(taskSchema.extend({ taskId: z.string().min(1).max(80) })).min(2).max(8) });
  const parsed = schema.parse(value) as PersistedWorkforcePlan;
  parseWorkforcePlanDraft({ summary: parsed.summary, tasks: parsed.tasks.map(({ taskId: _taskId, ...task }) => task) });
  if (new Set(parsed.tasks.map((task) => task.taskId)).size !== parsed.tasks.length) throw new Error("Persisted task identifiers must be unique.");
  return parsed;
}
