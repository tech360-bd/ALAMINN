import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { checkAdminRateLimit, fail, ok, pagination, searchWhere, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { dropOutboundEmailJob, retryOutboundEmailJob, type OutboundEmailStatus } from "@/lib/email/queue";

export const dynamic = "force-dynamic";

const STATUSES: readonly string[] = [
  "pending",
  "sending",
  "sent",
  "dead_letter",
  "dropped",
] satisfies readonly OutboundEmailStatus[];

/**
 * GET /api/v1/admin/email-queue
 * -----------------------------
 * Paginated view of the durable outbound email queue for operators: what is
 * waiting, what failed and why, what was delivered. Filterable by status and
 * searchable by recipient/subject. Requires the `email.send` permission.
 *
 * The rendered bodies (`html`, `text`) and `meta` are deliberately NOT
 * returned: they contain password-reset links and one-time codes.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "email.send");
  if (guard.denied) return guard.response;

  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const q = url.searchParams.get("q")?.trim() || null;
  const { skip, take, page, pageSize } = pagination(req);
  const where = {
    ...searchWhere(q, ["recipient", "subject"]),
    ...(status && status !== "all" && STATUSES.includes(status) ? { status } : {}),
  };

  try {
    const [items, total, counts] = await Promise.all([
      db.outboundEmailJob.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take,
        select: {
          id: true,
          idempotencyKey: true,
          recipient: true,
          cc: true,
          bcc: true,
          subject: true,
          templateKey: true,
          triggeredBy: true,
          status: true,
          attempts: true,
          maxAttempts: true,
          nextAttemptAt: true,
          lastAttemptAt: true,
          sentAt: true,
          provider: true,
          providerId: true,
          error: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      db.outboundEmailJob.count({ where }),
      db.outboundEmailJob.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);

    return ok(items, "Email queue loaded.", {
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      counts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])),
    });
  } catch (e) {
    return fail("Failed to load the email queue.", [serverErrorId(e, "v1/admin/email-queue")], 500);
  }
}

/**
 * POST /api/v1/admin/email-queue
 * ------------------------------
 * Operator recovery for a single job: `{ action: "retry", id }` moves a
 * dead-lettered or pending job to an immediate retry; `{ action: "drop", id }`
 * cancels it. `id` is the job id or its idempotency key. Requires
 * `email.send`; every action is audited.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "email.send");
  if (guard.denied) return guard.response;

  if (!checkAdminRateLimit(`email-queue:${guard.session.userId}`, 30, 60_000).allowed) {
    return fail("Too many queue actions. Please wait before trying again.", ["rate_limited"], 429);
  }

  const body = await readBoundedJsonOrThrow(req).catch(() => null);
  if (!body) return fail("Invalid JSON body.");

  const { action, id } = body as Record<string, unknown>;
  const jobId = typeof id === "string" ? id.trim() : "";
  if (!jobId || jobId.length > 191) return fail("id is required.", ["missing_id"]);
  if (action !== "retry" && action !== "drop") return fail("action must be retry or drop.", ["invalid_action"]);

  try {
    const job = action === "retry" ? await retryOutboundEmailJob(jobId) : await dropOutboundEmailJob(jobId);
    if (!job) return fail("Email job not found.", ["not_found"], 404);
    if (action === "retry" && job.status === "sent") {
      return fail("Email job was already delivered.", ["already_sent"], 409);
    }

    await writeAudit(guard.session, `email_queue.${action}`, "OutboundEmailJob", job.id, {
      idempotencyKey: job.idempotencyKey,
      status: job.status,
    });

    return ok(
      { id: job.id, status: job.status, attempts: job.attempts, nextAttemptAt: job.nextAttemptAt },
      action === "retry" ? "Email job queued for retry." : "Email job dropped.",
    );
  } catch (e) {
    return fail("Failed to update the email job.", [serverErrorId(e, "v1/admin/email-queue")], 500);
  }
}
