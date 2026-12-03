/**
 * Shared lock for the two weekly Higher-Study cycles (the change monitor and
 * the intelligence pipeline). Both write the same evidence, conflict and
 * review tables, so they must never run at the same time.
 *
 * The lock is a row in HigherStudyMonitoringRun whose id is the key of the
 * current two-hour window. A "running row younger than two hours" check alone
 * is not a lock: two requests can both see no row and both insert one. With
 * the window key as the primary key the claim is a single atomic write on
 * every supported database — a concurrent caller either loses the
 * compare-and-set or hits the primary key — and a hard crash still releases
 * the lock after the window instead of blocking the cycles forever.
 */
import { db } from "@/lib/db";

export const CYCLE_LOCK_WINDOW_MS = 2 * 60 * 60 * 1000;
const NEXT_RUN_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ERROR_CHARS = 2_000;

export type CycleLock =
  | { ok: true; runId: string }
  | { ok: false; runId: string; reason: "run_already_in_progress" };

export function cycleWindowId(now: Date): string {
  return `cycle-${Math.floor(now.getTime() / CYCLE_LOCK_WINDOW_MS)}`;
}

export async function acquireMonitoringCycle(now = new Date()): Promise<CycleLock> {
  const stale = new Date(now.getTime() - CYCLE_LOCK_WINDOW_MS);
  const running = await db.higherStudyMonitoringRun.findFirst({
    where: { status: "running", startedAt: { gt: stale } },
    orderBy: { startedAt: "desc" },
    select: { id: true },
  });
  if (running) return { ok: false, runId: running.id, reason: "run_already_in_progress" };

  const runId = cycleWindowId(now);
  const nextRunAt = new Date(now.getTime() + NEXT_RUN_MS);
  // A finished row in this window is recycled so an operator can re-run a
  // cycle immediately; the compare-and-set keeps that atomic too.
  const recycled = await db.higherStudyMonitoringRun.updateMany({
    where: { id: runId, status: { in: ["completed", "failed"] } },
    data: {
      status: "running",
      startedAt: now,
      completedAt: null,
      sourcesChecked: 0,
      sourcesFailed: 0,
      changesDetected: 0,
      error: null,
      nextRunAt,
    },
  });
  if (recycled.count === 1) return { ok: true, runId };

  try {
    await db.higherStudyMonitoringRun.create({
      data: { id: runId, status: "running", startedAt: now, nextRunAt },
    });
    return { ok: true, runId };
  } catch (error) {
    // Another caller created this window's row first; it holds the lock.
    if ((error as { code?: unknown } | null)?.code === "P2002") {
      return { ok: false, runId, reason: "run_already_in_progress" };
    }
    throw error;
  }
}

export async function completeMonitoringCycle(
  runId: string,
  stats: { sourcesChecked: number; sourcesFailed: number; changesDetected: number },
): Promise<void> {
  await db.higherStudyMonitoringRun.update({
    where: { id: runId },
    data: { status: "completed", completedAt: new Date(), error: null, ...stats },
  });
}

/**
 * Release the lock after an unexpected failure. The reason is recorded on the
 * run so a cycle that never reached its sources is not left looking like a
 * cycle that is still in progress.
 */
export async function failMonitoringCycle(runId: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  await db.higherStudyMonitoringRun
    .update({
      where: { id: runId },
      data: {
        status: "failed",
        completedAt: new Date(),
        error: message.slice(0, MAX_ERROR_CHARS),
      },
    })
    .catch(() => null);
}
