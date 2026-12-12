import { db } from "@/lib/db";
import { logger } from "@/lib/logger";

/**
 * Audit writing for the Intelligence Grid.
 *
 * The previous iteration wrote audit rows with `.catch(() => null)`, which meant
 * an audit failure was invisible: the mutation committed, the response said
 * success, and the trail was missing the record. That is the one failure mode an
 * audit trail cannot have, so this module does two things differently.
 *
 *   1. **It never swallows.** A failure is logged with the action and resource,
 *      and reported to the caller, which decides what to do.
 *   2. **It distinguishes a lost record from a refused one.** If the write
 *      throws, the caller is told *after* the mutation has happened. The caller
 *      can then say so in the response rather than claiming a clean success.
 *
 * The caller still owns the transaction boundary, because the point at which an
 * audit row must commit depends on the operation: a task transition and its
 * audit sit in one transaction, whereas a provider health check has its own
 * record and does not need one.
 */

export type GridAuditInput = {
  action: string;
  resource: string;
  resourceId: string;
  actorId: string;
  actorRole: string;
  /** Anything worth reconstructing later. Never a secret; never a raw payload. */
  meta?: Record<string, unknown>;
  /** Optional link to the approval that authorised the action. */
  approvalRef?: string | null;
  result?: "ok" | "refused" | "failed";
};

export type GridAuditResult = { written: true } | { written: false; error: string };

/**
 * Write one audit row.
 *
 * Returns whether the row was actually written. It does not throw: an audit
 * failure must not roll back a completed mutation, but it must be *reported*, so
 * the caller can include `audit: "not_recorded"` in the response. Silently
 * returning success while the trail is empty is the thing being fixed here.
 */
export async function writeGridAudit(input: GridAuditInput): Promise<GridAuditResult> {
  try {
    await db.brahmaAuditLog.create({
      data: {
        action: input.action,
        resource: input.resource,
        resourceId: input.resourceId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        meta: JSON.stringify({
          ...(input.meta ?? {}),
          ...(input.approvalRef ? { approvalRef: input.approvalRef } : {}),
          ...(input.result ? { result: input.result } : {}),
        }),
      },
    });
    return { written: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    logger.error("grid.audit.write_failed", {
      action: input.action,
      resource: input.resource,
      resourceId: input.resourceId,
      error: message,
    });
    return { written: false, error: message };
  }
}

/**
 * Write a row inside an existing transaction.
 *
 * Use this when the mutation and its audit must commit together — a state change
 * without its audit row is exactly the gap the directive forbids. Throwing here
 * is correct, because the surrounding transaction rolls back and the caller
 * returns a failure rather than a success with a missing record.
 */
export async function writeGridAuditInTx(
  tx: Pick<typeof db, "brahmaAuditLog">,
  input: GridAuditInput,
): Promise<void> {
  await tx.brahmaAuditLog.create({
    data: {
      action: input.action,
      resource: input.resource,
      resourceId: input.resourceId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      meta: JSON.stringify({
        ...(input.meta ?? {}),
        ...(input.approvalRef ? { approvalRef: input.approvalRef } : {}),
        ...(input.result ? { result: input.result } : {}),
      }),
    },
  });
}

/**
 * Response metadata for an audit write that did not land.
 *
 * Spread into a route's `meta` so a client sees that the mutation happened but
 * its record did not. This is the difference between "we deleted it" and "we
 * deleted it and cannot prove who asked".
 */
export function auditMeta(result: GridAuditResult): Record<string, unknown> {
  return result.written ? {} : { audit: "not_recorded", auditError: result.error };
}
