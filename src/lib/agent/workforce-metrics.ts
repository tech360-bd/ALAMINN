/**
 * AI Workforce performance metrics.
 * -------------------------------------------------------------------
 * Per-agent counters computed from persisted AiTask rows (one row per
 * specialist draft). Nothing is estimated; a number that cannot be read
 * is returned as `null`. All metrics are gated by the caller's permission
 * at the route layer.
 */
import { db } from "@/lib/db";
import {
  WORKFORCE_DOMAINS,
  WORKFORCE_REGISTRY,
  type WorkforceDomain,
} from "./workforce-registry";

export interface WorkforceAgentMetrics {
  id: string;
  name: string;
  domain: WorkforceDomain;
  workflow: string;
  /** Total specialist tasks ever created. */
  tasks: number;
  active: number;
  awaitingApproval: number;
  approved: number;
  delivered: number;
  failed: number;
  cancelled: number;
  /** Mean duration in seconds across completed rows; null when none. */
  avgDurationSeconds: number | null;
  lastRunAt: string | null;
  /** (approved + delivered) / (approved + delivered + failed); null when no terminal runs. */
  successRate: number | null;
}

const ACTIVE_STATUSES = ["queued", "accepted", "researching", "processing", "quality-review", "safety-review"];

/** Compute metrics for the full 25-agent workforce (or a single agent). */
export async function getWorkforceMetrics(onlyAgentId?: string): Promise<WorkforceAgentMetrics[]> {
  const agents = onlyAgentId
    ? WORKFORCE_REGISTRY.filter((agent) => agent.id === onlyAgentId)
    : [...WORKFORCE_REGISTRY];
  const workflows = agents.map((agent) => agent.workflow);
  if (workflows.length === 0) return [];

  const [statusRows, durationRows, lastRows] = await Promise.all([
    db.aiTask.groupBy({
      by: ["workflow", "status"],
      where: { workflow: { in: workflows } },
      _count: { _all: true },
    }),
    db.aiTask.findMany({
      where: { workflow: { in: workflows }, completedAt: { not: null } },
      select: { workflow: true, createdAt: true, completedAt: true },
      take: 500,
    }),
    db.aiTask.findMany({
      where: { workflow: { in: workflows } },
      select: { workflow: true, createdAt: true, completedAt: true },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  ]);

  const statusBuckets = new Map<string, Map<string, number>>();
  for (const row of statusRows) {
    let bucket = statusBuckets.get(row.workflow);
    if (!bucket) {
      bucket = new Map();
      statusBuckets.set(row.workflow, bucket);
    }
    bucket.set(row.status, (bucket.get(row.status) ?? 0) + row._count._all);
  }

  const durations = new Map<string, number[]>();
  for (const row of durationRows) {
    if (!row.completedAt) continue;
    const seconds = Math.max(0, (row.completedAt.getTime() - row.createdAt.getTime()) / 1000);
    const list = durations.get(row.workflow) ?? [];
    list.push(seconds);
    durations.set(row.workflow, list);
  }

  const lastRunAt = new Map<string, string>();
  for (const row of lastRows) {
    if (!lastRunAt.has(row.workflow)) lastRunAt.set(row.workflow, (row.completedAt ?? row.createdAt).toISOString());
  }

  const count = (bucket: Map<string, number>, statuses: string[]) =>
    statuses.reduce((sum, status) => sum + (bucket.get(status) ?? 0), 0);

  return agents.map((agent) => {
    const bucket = statusBuckets.get(agent.workflow) ?? new Map<string, number>();

    const active = count(bucket, ACTIVE_STATUSES);
    const awaitingApproval = count(bucket, ["awaiting-approval"]);
    const approved = count(bucket, ["approved"]);
    const delivered = count(bucket, ["delivered"]);
    const failed = count(bucket, ["failed"]);
    const cancelled = count(bucket, ["cancelled"]);
    const draft = count(bucket, ["draft"]);
    const tasks = active + awaitingApproval + approved + delivered + failed + cancelled + draft;

    const agentDurations = durations.get(agent.workflow) ?? [];
    const avgDurationSeconds =
      agentDurations.length > 0
        ? Math.round((agentDurations.reduce((a, b) => a + b, 0) / agentDurations.length) * 10) / 10
        : null;

    const terminal = approved + delivered + failed;

    return {
      id: agent.id,
      name: agent.name,
      domain: agent.domain,
      workflow: agent.workflow,
      tasks,
      active,
      awaitingApproval,
      approved,
      delivered,
      failed,
      cancelled,
      avgDurationSeconds,
      lastRunAt: lastRunAt.get(agent.workflow) ?? null,
      successRate: terminal > 0 ? Math.round(((approved + delivered) / terminal) * 100) / 100 : null,
    };
  });
}

/** Domain rollups for the Command Center summary. */
export async function getWorkforceDomainSummary() {
  const agents = await getWorkforceMetrics();
  return WORKFORCE_DOMAINS.map((domain) => {
    const members = agents.filter((agent) => agent.domain === domain);
    return {
      domain,
      agents: members.length,
      tasks: members.reduce((sum, agent) => sum + agent.tasks, 0),
      active: members.reduce((sum, agent) => sum + agent.active, 0),
      awaitingApproval: members.reduce((sum, agent) => sum + agent.awaitingApproval, 0),
      delivered: members.reduce((sum, agent) => sum + agent.delivered, 0),
      failed: members.reduce((sum, agent) => sum + agent.failed, 0),
    };
  });
}
