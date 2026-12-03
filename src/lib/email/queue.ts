/**
 * Canonical durable Email Queue (`OutboundEmailJob`) + transactional sender.
 * --------------------------------------------------------------------------
 * Consolidates transactional email retries, `/api/cron/email-queue`, and
 * `mini-services/email-worker` onto a single DB-backed queue state machine:
 *
 *   States:
 *     - "pending"     — eligible for atomic lease claim when `nextAttemptAt <= now`
 *     - "sending"     — leased by a worker (`leaseOwner`, `leaseExpiresAt`)
 *     - "sent"        — delivered (`provider`, `providerId`, `sentAt`)
 *     - "dead_letter" — exhausted `maxAttempts` (`error` preserved; operator-recoverable)
 *     - "dropped"     — explicitly cancelled by an authorized operator
 *
 * Delivery guarantee: at-least-once. `sendTransactional()` writes the job row
 * BEFORE the first delivery attempt (the row is born leased to the caller),
 * so a crash between the caller's own commit and the send — or during the
 * send — cannot lose the email: the lease expires and the queue retries it.
 * The price is that a process killed after the provider accepted a message
 * but before the row is updated will send that message once more on recovery.
 * Callers that must not be retried (a password reset whose token is only
 * stored when the first send succeeds) pass `durable: false`.
 */

import { randomBytes } from "node:crypto";
import { sendEmail, type EmailAddress, type EmailMessage, type EmailResult } from "./transport";
import { EMAIL_TEMPLATES, type EmailTemplateKey, type TemplateResult } from "./templates";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

export type OutboundEmailStatus = "pending" | "sending" | "sent" | "dead_letter" | "dropped";

export type SendEmailOptions = {
  to: EmailAddress | EmailAddress[];
  cc?: EmailAddress | EmailAddress[];
  bcc?: EmailAddress | EmailAddress[];
  ipHash?: string | null;
  triggeredBy?: string;
  skipLog?: boolean;
  idempotencyKey?: string;
  /**
   * Write a durable queue row before the first delivery attempt (default
   * true). Set to false when the caller abandons the operation if this send
   * fails — a queued retry would then carry a link or code that was never
   * persisted.
   */
  durable?: boolean;
};

export interface EnqueueOutboundEmailInput {
  idempotencyKey?: string;
  recipient: string;
  cc?: string | null;
  bcc?: string | null;
  subject: string;
  html?: string | null;
  text?: string | null;
  templateKey?: string | null;
  triggeredBy?: string | null;
  reason?: string | null;
  meta?: Record<string, unknown> | null;
  maxAttempts?: number;
  nextAttemptAt?: Date;
}

const DEFAULT_MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 15 * 60_000; // 15m cap
const LEASE_DURATION_MS = 2 * 60_000; // 2m lease before crash recovery

export function computeEmailBackoffMs(attempts: number): number {
  const safeAttempt = Math.max(1, attempts);
  return Math.min(BASE_BACKOFF_MS * Math.pow(2, safeAttempt - 1), MAX_BACKOFF_MS);
}

function serializeAddresses(addr?: EmailAddress | EmailAddress[]): string | null {
  if (!addr) return null;
  const list = Array.isArray(addr) ? addr : [addr];
  const formatted = list
    .map((item) => (typeof item === "string" ? item.trim() : item.address.trim()))
    .filter(Boolean);
  return formatted.length > 0 ? formatted.join(", ") : null;
}

/** Prisma's unique-constraint violation: a concurrent writer created the same key. */
function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

function newIdempotencyKey(): string {
  return `emj_${Date.now().toString(36)}_${randomBytes(8).toString("hex")}`;
}

function jobData(input: EnqueueOutboundEmailInput, idempotencyKey: string) {
  return {
    idempotencyKey,
    recipient: input.recipient.trim(),
    cc: input.cc ?? null,
    bcc: input.bcc ?? null,
    subject: input.subject,
    html: input.html ?? null,
    text: input.text ?? null,
    templateKey: input.templateKey ?? null,
    triggeredBy: input.triggeredBy ?? null,
    reason: input.reason ?? null,
    meta: input.meta ? JSON.stringify(input.meta) : null,
    maxAttempts: Math.min(Math.max(input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS, 1), 10),
  };
}

/**
 * Enqueue (or idempotently reuse) a durable outbound email job.
 */
export async function enqueueOutboundEmail(input: EnqueueOutboundEmailInput) {
  const idempotencyKey = input.idempotencyKey?.trim() || newIdempotencyKey();

  const existing = await db.outboundEmailJob.findUnique({
    where: { idempotencyKey },
  });
  if (existing) {
    return { job: existing, reused: true };
  }

  try {
    const job = await db.outboundEmailJob.create({
      data: {
        ...jobData(input, idempotencyKey),
        status: "pending",
        attempts: 0,
        nextAttemptAt: input.nextAttemptAt ?? new Date(),
      },
    });
    return { job, reused: false };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Lost the race with a concurrent enqueue of the same key. The winner's
    // row is the job; the caller must not create a second one.
    const job = await db.outboundEmailJob.findUnique({ where: { idempotencyKey } });
    if (!job) throw error;
    return { job, reused: true };
  }
}

/**
 * Create a job that is already leased to `workerId`, so no other worker can
 * claim it while the caller makes the first delivery attempt. Used by
 * `sendTransactional()`; a crash during that attempt is recovered when the
 * lease expires.
 */
async function createLeasedOutboundEmail(input: EnqueueOutboundEmailInput, workerId: string) {
  const idempotencyKey = input.idempotencyKey?.trim() || newIdempotencyKey();
  const now = new Date();
  try {
    const job = await db.outboundEmailJob.create({
      data: {
        ...jobData(input, idempotencyKey),
        status: "sending",
        attempts: 1,
        lastAttemptAt: now,
        nextAttemptAt: now,
        leaseOwner: workerId,
        leaseExpiresAt: new Date(now.getTime() + LEASE_DURATION_MS),
      },
    });
    return { job, reused: false };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const job = await db.outboundEmailJob.findUnique({ where: { idempotencyKey } });
    if (!job) throw error;
    return { job, reused: true };
  }
}

/**
 * Recover expired worker leases back to `pending` (or `dead_letter` if maxAttempts exhausted).
 */
export async function recoverExpiredEmailLeases(now = new Date()): Promise<{
  requeued: number;
  deadLettered: number;
}> {
  const expired = await db.outboundEmailJob.findMany({
    where: {
      status: "sending",
      leaseExpiresAt: { lt: now },
    },
    select: { id: true, attempts: true, maxAttempts: true },
    take: 100,
  });

  let requeued = 0;
  let deadLettered = 0;

  for (const row of expired) {
    if (row.attempts >= row.maxAttempts) {
      const updated = await db.outboundEmailJob.updateMany({
        where: { id: row.id, status: "sending", leaseExpiresAt: { lt: now } },
        data: {
          status: "dead_letter",
          leaseOwner: null,
          leaseExpiresAt: null,
          error: "Worker lease expired after maximum delivery attempts.",
        },
      });
      deadLettered += updated.count;
    } else {
      const updated = await db.outboundEmailJob.updateMany({
        where: { id: row.id, status: "sending", leaseExpiresAt: { lt: now } },
        data: {
          status: "pending",
          leaseOwner: null,
          leaseExpiresAt: null,
          nextAttemptAt: new Date(now.getTime() + computeEmailBackoffMs(row.attempts)),
          error: "Recovered from expired worker lease.",
        },
      });
      requeued += updated.count;
    }
  }

  return { requeued, deadLettered };
}

type LeasedJob = { id: string; maxAttempts: number };

/**
 * Persist the outcome of one delivery attempt for a job the caller holds the
 * lease on. Shared by the queue worker and by `sendTransactional()` so both
 * paths record identical state transitions.
 */
async function recordDeliveryOutcome(
  job: LeasedJob,
  workerId: string,
  result: EmailResult,
  attempt: number,
): Promise<"sent" | "retried" | "dead_lettered"> {
  if (result.success && result.provider !== "console") {
    await db.outboundEmailJob.updateMany({
      where: { id: job.id, leaseOwner: workerId },
      data: {
        status: "sent",
        provider: result.provider,
        providerId: result.messageId ?? null,
        sentAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
        error: null,
      },
    });
    return "sent";
  }

  const errMsg = (result.error || "No real email transport configured").slice(0, 500);
  if (attempt >= job.maxAttempts) {
    await db.outboundEmailJob.updateMany({
      where: { id: job.id, leaseOwner: workerId },
      data: {
        status: "dead_letter",
        provider: result.provider,
        leaseOwner: null,
        leaseExpiresAt: null,
        error: errMsg,
      },
    });
    return "dead_lettered";
  }

  await db.outboundEmailJob.updateMany({
    where: { id: job.id, leaseOwner: workerId },
    data: {
      status: "pending",
      provider: result.provider,
      leaseOwner: null,
      leaseExpiresAt: null,
      nextAttemptAt: new Date(Date.now() + computeEmailBackoffMs(attempt)),
      error: errMsg,
    },
  });
  return "retried";
}

/**
 * Atomically claim due pending jobs and execute delivery with idempotency,
 * exponential backoff, and dead-letter handling.
 */
export async function processOutboundEmailJobs(options?: {
  limit?: number;
  workerId?: string;
  transportFn?: (msg: EmailMessage) => Promise<EmailResult>;
  /**
   * Stop claiming new jobs once this much wall-clock time has passed, so a
   * scheduled caller with a hard timeout (the cron route allows 60 s) is not
   * killed in the middle of a delivery. Unclaimed jobs stay pending.
   */
  budgetMs?: number;
}): Promise<{
  sent: number;
  retried: number;
  deadLettered: number;
  requeuedLeases: number;
  configured: boolean;
}> {
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 50);
  const workerId = options?.workerId || `worker_${process.pid}_${randomBytes(4).toString("hex")}`;
  const deliver = options?.transportFn ?? sendEmail;
  const deadline =
    typeof options?.budgetMs === "number" && Number.isFinite(options.budgetMs)
      ? Date.now() + Math.max(0, options.budgetMs)
      : Number.POSITIVE_INFINITY;

  if (!options?.transportFn && !env().emailConfigured) {
    return { sent: 0, retried: 0, deadLettered: 0, requeuedLeases: 0, configured: false };
  }

  const now = new Date();
  const leaseRecovery = await recoverExpiredEmailLeases(now);

  const candidates = await db.outboundEmailJob.findMany({
    where: {
      status: "pending",
      nextAttemptAt: { lte: now },
    },
    orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
    take: limit,
  });

  let sent = 0;
  let retried = 0;
  let deadLettered = 0;

  for (const candidate of candidates) {
    if (Date.now() >= deadline) break;

    const claimNow = new Date();
    const leaseExpiresAt = new Date(claimNow.getTime() + LEASE_DURATION_MS);
    const claimed = await db.outboundEmailJob.updateMany({
      where: {
        id: candidate.id,
        status: "pending",
        nextAttemptAt: { lte: claimNow },
      },
      data: {
        status: "sending",
        leaseOwner: workerId,
        leaseExpiresAt,
        attempts: { increment: 1 },
        lastAttemptAt: claimNow,
      },
    });
    if (claimed.count === 0) continue;

    const currentAttempt = candidate.attempts + 1;
    let parsedMeta: Record<string, unknown> | null = null;
    if (candidate.meta) {
      try {
        parsedMeta = JSON.parse(candidate.meta) as Record<string, unknown>;
      } catch {
        parsedMeta = null;
      }
    }

    let result: EmailResult;
    if (parsedMeta?.forceFail === true) {
      result = {
        success: false,
        provider: "none",
        error: "synthetic_failure_forced",
        durationMs: 0,
      };
    } else {
      const textBody = candidate.text ?? "";
      const htmlBody = candidate.html ?? `<p>${textBody.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</p>`;
      result = await deliver({
        to: candidate.recipient,
        ...(candidate.cc ? { cc: candidate.cc } : {}),
        ...(candidate.bcc ? { bcc: candidate.bcc } : {}),
        subject: candidate.subject,
        html: htmlBody,
        text: textBody,
        headers: {
          "X-Idempotency-Key": candidate.idempotencyKey,
        },
      });
    }

    const outcome = await recordDeliveryOutcome(candidate, workerId, result, currentAttempt);
    if (outcome === "sent") sent += 1;
    else if (outcome === "dead_lettered") deadLettered += 1;
    else retried += 1;
  }

  return {
    sent,
    retried,
    // Jobs whose lease expired on their last allowed attempt are dead-lettered
    // by the recovery pass; count them too, or the cron summary under-reports.
    deadLettered: deadLettered + leaseRecovery.deadLettered,
    requeuedLeases: leaseRecovery.requeued,
    configured: true,
  };
}

/** Operator recovery: move a `dead_letter` or `pending` job to immediate retry. */
export async function retryOutboundEmailJob(idOrKey: string) {
  const job = await db.outboundEmailJob.findFirst({
    where: {
      OR: [{ id: idOrKey }, { idempotencyKey: idOrKey }],
    },
  });
  if (!job) return null;
  if (job.status === "sent") return job;

  return db.outboundEmailJob.update({
    where: { id: job.id },
    data: {
      status: "pending",
      attempts: job.status === "dead_letter" ? 0 : job.attempts,
      nextAttemptAt: new Date(),
      leaseOwner: null,
      leaseExpiresAt: null,
      error: null,
    },
  });
}

/** Operator cancellation: mark a queued or dead-letter job as `dropped`. */
export async function dropOutboundEmailJob(idOrKey: string) {
  const job = await db.outboundEmailJob.findFirst({
    where: {
      OR: [{ id: idOrKey }, { idempotencyKey: idOrKey }],
    },
  });
  if (!job) return null;
  return db.outboundEmailJob.update({
    where: { id: job.id },
    data: {
      status: "dropped",
      leaseOwner: null,
      leaseExpiresAt: null,
      error: "dropped_by_operator",
    },
  });
}

type ExistingJob = {
  status: string;
  provider: string | null;
  providerId: string | null;
  error: string | null;
};

/**
 * Result for a job that already exists under the caller's idempotency key:
 * delivered, still queued, or finished without delivery. Nothing is sent
 * again — that is the point of the key.
 */
function resultForExistingJob(job: ExistingJob): EmailResult {
  const delivered = job.status === "sent";
  const queued = job.status === "pending" || job.status === "sending";
  const provider = (job.provider as EmailResult["provider"] | null) ?? "none";
  if (delivered) {
    return { success: true, ...(job.providerId ? { messageId: job.providerId } : {}), provider, durationMs: 0 };
  }
  if (queued) {
    return { success: true, provider, durationMs: 0 };
  }
  return {
    success: false,
    provider,
    error: job.error ?? `Job is ${job.status}.`,
    durationMs: 0,
  };
}

/**
 * Send a transactional email using a named template.
 *
 * When a transport is configured, the job row is written first and is born
 * leased to this caller; the first delivery attempt then happens inline and
 * its outcome is recorded on the row. A failed attempt leaves the job
 * `pending` with exponential backoff for the queue worker; a process that
 * dies mid-attempt is covered by lease recovery. Pass `durable: false` when
 * a queued retry would be wrong (see `SendEmailOptions.durable`).
 */
export async function sendTransactional<K extends EmailTemplateKey>(
  templateKey: K,
  params: Parameters<(typeof EMAIL_TEMPLATES)[K]>[0],
  options: SendEmailOptions,
): Promise<EmailResult> {
  let rendered: TemplateResult;
  try {
    const fn = EMAIL_TEMPLATES[templateKey] as (p: typeof params) => TemplateResult;
    rendered = fn(params);
  } catch (err) {
    const result: EmailResult = {
      success: false,
      provider: "none",
      error: `Template render failed: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: 0,
    };
    if (!options.skipLog) await logEmail(templateKey, options, result, 0);
    return result;
  }

  const message: EmailMessage = {
    to: options.to,
    cc: options.cc,
    bcc: options.bcc,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  };

  const recipient = serializeAddresses(options.to);
  const durable = options.durable !== false && env().emailConfigured && recipient !== null;
  let leased: LeasedJob | null = null;
  let workerId = "";

  if (durable && recipient) {
    workerId = `tx_${process.pid}_${randomBytes(4).toString("hex")}`;
    try {
      const { job, reused } = await createLeasedOutboundEmail(
        {
          idempotencyKey: options.idempotencyKey,
          recipient,
          cc: serializeAddresses(options.cc),
          bcc: serializeAddresses(options.bcc),
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          templateKey,
          triggeredBy: options.triggeredBy ?? null,
        },
        workerId,
      );
      if (reused) {
        // The same logical email is already queued or delivered.
        return resultForExistingJob(job);
      }
      leased = { id: job.id, maxAttempts: job.maxAttempts };
    } catch (err) {
      // A database problem must not stop the email: send without a queue
      // record, exactly as before the queue existed.
      console.error("[email] Failed to enqueue durable job; sending without a queue record:", err);
    }
  }

  const result = await sendEmail(message);
  if (!options.skipLog) {
    await logEmail(templateKey, options, result, 1);
  }

  if (leased) {
    const job = leased;
    await recordDeliveryOutcome(job, workerId, result, 1).catch((err) => {
      // The lease expires and the queue retries the job.
      console.error("[email] Failed to record delivery outcome for job", job.id, err);
    });
  }

  return result;
}

async function logEmail(
  templateKey: string,
  options: SendEmailOptions,
  result: EmailResult,
  attempt: number,
): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        action: `email.${result.success ? "sent" : "failed"}`,
        resource: "email",
        resourceId: result.messageId || templateKey,
        meta: JSON.stringify({
          template: templateKey,
          provider: result.provider,
          attempt,
          durationMs: result.durationMs,
          error: result.error || null,
          triggeredBy: options.triggeredBy || null,
        }),
        ipHash: options.ipHash || null,
      },
    });
  } catch {
    // Best-effort audit logging
  }
}
