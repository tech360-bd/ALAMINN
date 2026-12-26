/**
 * Session hindsight — propose durable process lessons from recent agent
 * work, for human-approved persistence into agent memory.
 *
 * Method adapted from Hindsight by Jeffrey Smith / EfficientStreet
 * (MIT, commit d43d7282058b, https://github.com/EfficientStreet/hindsight)
 * — see docs/agent-skills/SOURCES.md. Adaptations for ALAMINN:
 *  - evidence comes from AiTask history + existing AgentMemoryRecord
 *   titles (no chat transcript access);
 *  - lessons are classified "proved" (same failure ≥2×, or repeated
 *   pattern) vs "suggested" (single occurrence — persisted only with
 *   the uncertainty stated in the entry, and only after explicit admin
 *   approval via the apply endpoint);
 *  - dedup: a proposal links to the most similar existing memory
 *   (token-overlap) so approval updates in place instead of duplicating.
 *
 * This module only PROPOSES. Nothing here writes memory; the admin API
 * applies approved lessons through saveAgentMemory / memory update.
 */
import { db } from "@/lib/db";

export interface HindsightTaskInput {
  id: string;
  workflow: string;
  status: string;
  objective: string;
  createdAt: Date | string;
  completedAt?: Date | string | null;
}

export interface HindsightMemoryInput {
  id: string;
  title: string;
}

export interface LessonProposal {
  title: string;
  content: string;
  evidence: "proved" | "suggested";
  occurrences: number;
  action: "create" | "update";
  relatedMemoryId: string | null;
  workflow: string;
  taskIds: string[];
}

const FAILED_STATUSES = new Set(["failed", "cancelled"]);
const SLOW_THRESHOLD_MS = 24 * 60 * 60 * 1000;
const STUCK_APPROVAL_MS = 7 * 24 * 60 * 60 * 1000;

const STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "this", "that", "when", "after",
  "before", "task", "workflow", "failed", "failure", "agent", "work",
]);

export function memoryTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !STOPWORDS.has(w)),
  );
}

/** Jaccard token overlap in [0, 1]; 0 when either side has no tokens. */
export function titleSimilarity(a: string, b: string): number {
  const ta = memoryTokens(a);
  const tb = memoryTokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const union = ta.size + tb.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function findRelatedMemory(
  title: string,
  memories: HindsightMemoryInput[],
  threshold = 0.35,
): HindsightMemoryInput | null {
  let best: HindsightMemoryInput | null = null;
  let bestScore = threshold;
  for (const m of memories) {
    const score = titleSimilarity(title, m.title);
    if (score >= bestScore) {
      best = m;
      bestScore = score;
    }
  }
  return best;
}

function toTime(v: Date | string | null | undefined): number {
  if (!v) return Number.NaN;
  const t = v instanceof Date ? v.getTime() : new Date(v).getTime();
  return Number.isFinite(t) ? t : Number.NaN;
}

/**
 * Distill lesson proposals from task history. Pure function — the same
 * inputs always produce the same proposals (no clock reads except the
 * injected `now`).
 */
export function distillSessionLessons(input: {
  tasks: HindsightTaskInput[];
  memories: HindsightMemoryInput[];
  now: Date | string;
}): LessonProposal[] {
  const now = toTime(input.now);
  const proposals: LessonProposal[] = [];

  const byWorkflow = new Map<string, HindsightTaskInput[]>();
  for (const t of input.tasks) {
    const list = byWorkflow.get(t.workflow) ?? [];
    list.push(t);
    byWorkflow.set(t.workflow, list);
  }

  const add = (p: Omit<LessonProposal, "relatedMemoryId" | "action">) => {
    const related = findRelatedMemory(p.title, input.memories);
    proposals.push({
      ...p,
      relatedMemoryId: related?.id ?? null,
      action: related ? "update" : "create",
    });
  };

  for (const [workflow, tasks] of byWorkflow) {
    const failed = tasks.filter((t) => FAILED_STATUSES.has(t.status));
    if (failed.length >= 2) {
      add({
        title: `Repeated failures in ${workflow} workflow`,
        content:
          `Process rule: check preconditions and inputs before starting the "${workflow}" workflow. ` +
          `It failed ${failed.length} times recently (tasks ${failed.map((t) => t.id).slice(0, 3).join(", ")}); ` +
          `identify the shared upstream cause first instead of retrying unchanged.`,
        evidence: "proved",
        occurrences: failed.length,
        workflow,
        taskIds: failed.map((t) => t.id),
      });
    } else if (failed.length === 1) {
      add({
        title: `First failure observed in ${workflow} workflow`,
        content:
          `(Seen once, not yet confirmed as a pattern) The "${workflow}" workflow failed once ` +
          `(task ${failed[0].id}). Watch for a second occurrence before treating this as a firm rule; ` +
          `if it repeats, diagnose the shared upstream cause rather than retrying unchanged.`,
        evidence: "suggested",
        occurrences: 1,
        workflow,
        taskIds: [failed[0].id],
      });
    }

    const slow = tasks.filter((t) => {
      const done = toTime(t.completedAt);
      const start = toTime(t.createdAt);
      return (
        Number.isFinite(done) &&
        Number.isFinite(start) &&
        done - start > SLOW_THRESHOLD_MS
      );
    });
    if (slow.length >= 2) {
      add({
        title: `Slow completions in ${workflow} workflow`,
        content:
          `Process rule: the "${workflow}" workflow took over 24h wall-clock on ${slow.length} recent tasks. ` +
          `Add an early checkpoint or split the work so progress and blockers surface within hours, not days.`,
        evidence: "proved",
        occurrences: slow.length,
        workflow,
        taskIds: slow.map((t) => t.id),
      });
    }
  }

  const stuck = input.tasks.filter(
    (t) =>
      t.status === "awaiting-approval" &&
      Number.isFinite(now) &&
      now - toTime(t.createdAt) > STUCK_APPROVAL_MS,
  );
  if (stuck.length >= 1) {
    add({
      title: "Approval queue aging beyond 7 days",
      content:
        `Process rule: ${stuck.length} task(s) have waited over 7 days for approval (${stuck
          .map((t) => t.id)
          .slice(0, 3)
          .join(", ")}). Review approval queues weekly; stale approvals block delivery silently.`,
      evidence: stuck.length >= 2 ? "proved" : "suggested",
      occurrences: stuck.length,
      workflow: "approvals",
      taskIds: stuck.map((t) => t.id),
    });
  }

  return proposals;
}

/** DB-backed distillation for the signed-in owner (proposals only). */
export async function distillFromDatabase(userId: string): Promise<LessonProposal[]> {
  const [tasks, memories] = await Promise.all([
    db.aiTask.findMany({
      where: { requesterId: userId },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        workflow: true,
        status: true,
        objective: true,
        createdAt: true,
        completedAt: true,
      },
    }),
    db.agentMemoryRecord.findMany({
      where: { userId },
      select: { id: true, title: true },
      take: 500,
    }),
  ]);
  return distillSessionLessons({ tasks, memories, now: new Date() });
}
