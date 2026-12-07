import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Durable email queue: state machine, enqueue-first transactional sends and
 * the processing budget, against an in-memory stand-in for Prisma.
 */

type Job = Record<string, unknown>;

const mocks = vi.hoisted(() => {
  const jobs = new Map<string, Job>();
  const audit: Record<string, unknown>[] = [];
  let sequence = 0;

  const matches = (job: Job, where: Record<string, unknown> = {}): boolean =>
    Object.entries(where).every(([key, condition]) => {
      if (key === "OR") return (condition as Record<string, unknown>[]).some((w) => matches(job, w));
      const value = job[key];
      if (condition !== null && typeof condition === "object" && !(condition instanceof Date)) {
        const c = condition as Record<string, unknown>;
        const asTime = (v: unknown) => new Date(v as string | number | Date).getTime();
        if ("equals" in c) return value === c.equals;
        if ("lte" in c) return value != null && asTime(value) <= asTime(c.lte);
        if ("lt" in c) return value != null && asTime(value) < asTime(c.lt);
        if ("gt" in c) return value != null && asTime(value) > asTime(c.gt);
        if ("increment" in c) return true;
        throw new Error(`unsupported condition ${JSON.stringify(c)}`);
      }
      return value === condition;
    });

  const apply = (job: Job, data: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(data)) {
      if (value !== null && typeof value === "object" && "increment" in (value as object)) {
        job[key] = Number(job[key] ?? 0) + Number((value as { increment: number }).increment);
      } else {
        job[key] = value;
      }
    }
    job.updatedAt = new Date();
  };

  const outboundEmailJob = {
    findUnique: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      for (const job of jobs.values()) if (matches(job, where)) return { ...job };
      return null;
    }),
    findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      for (const job of jobs.values()) if (matches(job, where)) return { ...job };
      return null;
    }),
    findMany: vi.fn(
      async ({
        where,
        take,
      }: {
        where?: Record<string, unknown>;
        orderBy?: unknown;
        take?: number;
      }) => {
        const found = [...jobs.values()].filter((job) => matches(job, where));
        found.sort(
          (a, b) =>
            new Date(a.nextAttemptAt as Date).getTime() - new Date(b.nextAttemptAt as Date).getTime() ||
            new Date(a.createdAt as Date).getTime() - new Date(b.createdAt as Date).getTime(),
        );
        return (take ? found.slice(0, take) : found).map((job) => ({ ...job }));
      },
    ),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      for (const job of jobs.values()) {
        if (job.idempotencyKey === data.idempotencyKey) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
      }
      const now = new Date();
      const job: Job = {
        id: `job-${++sequence}`,
        status: "pending",
        attempts: 0,
        maxAttempts: 5,
        nextAttemptAt: now,
        leaseOwner: null,
        leaseExpiresAt: null,
        provider: null,
        providerId: null,
        error: null,
        lastAttemptAt: null,
        sentAt: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      jobs.set(job.id as string, job);
      return { ...job };
    }),
    updateMany: vi.fn(
      async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const job of jobs.values()) {
          if (!matches(job, where)) continue;
          apply(job, data);
          count += 1;
        }
        return { count };
      },
    ),
    update: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      for (const job of jobs.values()) {
        if (!matches(job, where)) continue;
        apply(job, data);
        return { ...job };
      }
      throw Object.assign(new Error("Record not found"), { code: "P2025" });
    }),
  };

  return {
    jobs,
    audit,
    db: { outboundEmailJob, auditLog: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { audit.push(data); return data; }) } },
    sendEmail: vi.fn(),
    emailConfigured: { value: true },
  };
});

vi.mock("@/lib/db", () => ({ db: mocks.db }));
vi.mock("@/lib/env", () => ({
  env: () => ({ emailConfigured: mocks.emailConfigured.value, siteUrl: "https://alaminn.info" }),
}));
vi.mock("@/lib/email/transport", () => ({ sendEmail: mocks.sendEmail }));

import {
  enqueueOutboundEmail,
  processOutboundEmailJobs,
  sendTransactional,
} from "@/lib/email/queue";

const resetParams = { name: "Ada", resetUrl: "https://alaminn.info/admin/reset-password?token=abc", expiresIn: "1 hour" };
const okResult = { success: true, provider: "smtp" as const, messageId: "msg-1", durationMs: 5 };
const failedResult = { success: false, provider: "smtp" as const, error: "smtp 421", durationMs: 5 };
const jobByKey = (key: string): Job => [...mocks.jobs.values()].find((job) => job.idempotencyKey === key)!;

beforeEach(() => {
  mocks.jobs.clear();
  mocks.audit.length = 0;
  mocks.emailConfigured.value = true;
  for (const model of [mocks.db.outboundEmailJob, mocks.db.auditLog]) {
    for (const fn of Object.values(model)) (fn as ReturnType<typeof vi.fn>).mockClear();
  }
  mocks.sendEmail.mockReset();
  mocks.sendEmail.mockResolvedValue(okResult);
});

describe("enqueueOutboundEmail", () => {
  it("creates a pending job", async () => {
    const { job, reused } = await enqueueOutboundEmail({ idempotencyKey: "k1", recipient: "a@example.invalid", subject: "Hi" });

    expect(reused).toBe(false);
    expect(job.status).toBe("pending");
    expect(job.attempts).toBe(0);
    expect(job.maxAttempts).toBe(5);
  });

  it("reuses the existing job for a known idempotency key without creating a second row", async () => {
    const first = await enqueueOutboundEmail({ idempotencyKey: "k1", recipient: "a@example.invalid", subject: "Hi" });
    const second = await enqueueOutboundEmail({ idempotencyKey: "k1", recipient: "a@example.invalid", subject: "Hi" });

    expect(second.reused).toBe(true);
    expect(second.job.id).toBe(first.job.id);
    expect(mocks.jobs.size).toBe(1);
  });

  it("returns the winner's row when a concurrent enqueue wins the unique-key race", async () => {
    const winner = await enqueueOutboundEmail({ idempotencyKey: "k1", recipient: "a@example.invalid", subject: "Hi" });
    // The lookup misses (as it would between the two writers' reads), then
    // the insert loses the race.
    mocks.db.outboundEmailJob.findUnique.mockResolvedValueOnce(null as never);

    const { job, reused } = await enqueueOutboundEmail({ idempotencyKey: "k1", recipient: "a@example.invalid", subject: "Hi" });

    expect(reused).toBe(true);
    expect(job.id).toBe(winner.job.id);
    expect(mocks.jobs.size).toBe(1);
  });
});

describe("sendTransactional", () => {
  it("writes the queue row before the first attempt and marks it sent on success", async () => {
    let jobsWhenSending = -1;
    mocks.sendEmail.mockImplementation(async () => {
      jobsWhenSending = mocks.jobs.size;
      return okResult;
    });

    const result = await sendTransactional("passwordReset", resetParams, { to: "ada@example.invalid", triggeredBy: "test" });

    expect(result).toEqual(okResult);
    expect(jobsWhenSending).toBe(1);
    const [job] = [...mocks.jobs.values()];
    expect(job.status).toBe("sent");
    expect(job.attempts).toBe(1);
    expect(job.provider).toBe("smtp");
    expect(job.providerId).toBe("msg-1");
    expect(job.leaseOwner).toBeNull();
    expect(job.sentAt).toBeInstanceOf(Date);
    expect(mocks.audit.at(-1)?.action).toBe("email.sent");
  });

  it("leaves the job pending with backoff when the first attempt fails", async () => {
    mocks.sendEmail.mockResolvedValue(failedResult);

    const result = await sendTransactional("passwordReset", resetParams, { to: "ada@example.invalid" });

    expect(result.success).toBe(false);
    const [job] = [...mocks.jobs.values()];
    expect(job.status).toBe("pending");
    expect(job.attempts).toBe(1);
    expect(job.error).toBe("smtp 421");
    expect(job.leaseOwner).toBeNull();
    expect(new Date(job.nextAttemptAt as Date).getTime()).toBeGreaterThan(Date.now());
    expect(mocks.audit.at(-1)?.action).toBe("email.failed");
  });

  it("still sends when the queue row cannot be written", async () => {
    mocks.db.outboundEmailJob.create.mockRejectedValueOnce(new Error("database is locked") as never);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await sendTransactional("passwordReset", resetParams, { to: "ada@example.invalid" });

    expect(result).toEqual(okResult);
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    expect(mocks.jobs.size).toBe(0);
    errorSpy.mockRestore();
  });

  it("does not queue anything when the caller opts out of durability", async () => {
    const result = await sendTransactional("passwordReset", resetParams, { to: "ada@example.invalid", durable: false });

    expect(result).toEqual(okResult);
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    expect(mocks.jobs.size).toBe(0);
  });

  it("does not queue anything when no transport is configured", async () => {
    mocks.emailConfigured.value = false;
    mocks.sendEmail.mockResolvedValue({ success: false, provider: "none", error: "No email transport configured", durationMs: 0 });

    const result = await sendTransactional("passwordReset", resetParams, { to: "ada@example.invalid" });

    expect(result.success).toBe(false);
    expect(mocks.jobs.size).toBe(0);
  });

  it("does not send a second time for an idempotency key that is already queued", async () => {
    await enqueueOutboundEmail({ idempotencyKey: "k1", recipient: "ada@example.invalid", subject: "Reset" });

    const result = await sendTransactional("passwordReset", resetParams, { to: "ada@example.invalid", idempotencyKey: "k1" });

    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
    expect(mocks.jobs.size).toBe(1);
  });

  it("reports the stored outcome for an idempotency key that already dead-lettered", async () => {
    await enqueueOutboundEmail({ idempotencyKey: "k1", recipient: "ada@example.invalid", subject: "Reset" });
    jobByKey("k1").status = "dead_letter";
    jobByKey("k1").error = "smtp 550";

    const result = await sendTransactional("passwordReset", resetParams, { to: "ada@example.invalid", idempotencyKey: "k1" });

    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(result.error).toBe("smtp 550");
  });
});

describe("processOutboundEmailJobs", () => {
  const seed = async (key: string, overrides: Partial<Job> = {}) => {
    const { job } = await enqueueOutboundEmail({ idempotencyKey: key, recipient: `${key}@example.invalid`, subject: key });
    Object.assign(mocks.jobs.get(job.id as string)!, overrides);
    return job.id as string;
  };

  it("claims and sends due jobs", async () => {
    const id = await seed("k1");
    const transport = vi.fn(async () => okResult);

    const summary = await processOutboundEmailJobs({ workerId: "w1", transportFn: transport });

    expect(summary).toMatchObject({ sent: 1, retried: 0, deadLettered: 0, configured: true });
    expect(mocks.jobs.get(id)!.status).toBe("sent");
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("retries a failed delivery with backoff until the attempt limit", async () => {
    const id = await seed("k1");
    const transport = vi.fn(async () => failedResult);

    const first = await processOutboundEmailJobs({ workerId: "w1", transportFn: transport });
    expect(first.retried).toBe(1);
    expect(mocks.jobs.get(id)!.status).toBe("pending");
    expect(mocks.jobs.get(id)!.attempts).toBe(1);

    // Jump to the last allowed attempt.
    Object.assign(mocks.jobs.get(id)!, { attempts: 4, nextAttemptAt: new Date(Date.now() - 1_000) });
    const last = await processOutboundEmailJobs({ workerId: "w1", transportFn: transport });
    expect(last.deadLettered).toBe(1);
    expect(mocks.jobs.get(id)!.status).toBe("dead_letter");
    expect(mocks.jobs.get(id)!.error).toBe("smtp 421");
  });

  it("stops claiming new jobs once the time budget is spent", async () => {
    const first = await seed("k1");
    const second = await seed("k2");
    const transport = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return okResult;
    });

    const summary = await processOutboundEmailJobs({ workerId: "w1", transportFn: transport, budgetMs: 5 });

    expect(summary.sent).toBe(1);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(mocks.jobs.get(first)!.status).toBe("sent");
    // The unclaimed job is untouched and stays eligible for the next run.
    expect(mocks.jobs.get(second)!.status).toBe("pending");
    expect(mocks.jobs.get(second)!.attempts).toBe(0);
  });

  it("does not claim a job another worker already leased", async () => {
    const id = await seed("k1", { status: "sending", leaseOwner: "other", leaseExpiresAt: new Date(Date.now() + 60_000) });
    const transport = vi.fn(async () => okResult);

    const summary = await processOutboundEmailJobs({ workerId: "w1", transportFn: transport });

    expect(summary.sent).toBe(0);
    expect(transport).not.toHaveBeenCalled();
    expect(mocks.jobs.get(id)!.leaseOwner).toBe("other");
  });

  it("recovers an expired lease back to pending with backoff", async () => {
    const id = await seed("k1", {
      status: "sending",
      attempts: 1,
      leaseOwner: "crashed",
      leaseExpiresAt: new Date(Date.now() - 1_000),
    });
    const transport = vi.fn(async () => okResult);

    const summary = await processOutboundEmailJobs({ workerId: "w1", transportFn: transport });

    expect(summary.requeuedLeases).toBe(1);
    // Recovery applies the normal backoff, so the job is not due in this run.
    expect(summary.sent).toBe(0);
    expect(transport).not.toHaveBeenCalled();
    const job = mocks.jobs.get(id)!;
    expect(job.status).toBe("pending");
    expect(job.leaseOwner).toBeNull();
    expect(job.error).toBe("Recovered from expired worker lease.");
    expect(new Date(job.nextAttemptAt as Date).getTime()).toBeGreaterThan(Date.now());
  });

  it("dead-letters an expired lease that already used its last attempt", async () => {
    const id = await seed("k1", {
      status: "sending",
      attempts: 5,
      maxAttempts: 5,
      leaseOwner: "crashed",
      leaseExpiresAt: new Date(Date.now() - 1_000),
    });

    const summary = await processOutboundEmailJobs({ workerId: "w1", transportFn: vi.fn(async () => okResult) });

    expect(summary.deadLettered).toBe(1);
    expect(mocks.jobs.get(id)!.status).toBe("dead_letter");
  });

  it("does nothing when no transport is configured", async () => {
    mocks.emailConfigured.value = false;
    await seed("k1");

    const summary = await processOutboundEmailJobs({ workerId: "w1" });

    expect(summary).toEqual({ sent: 0, retried: 0, deadLettered: 0, requeuedLeases: 0, configured: false });
    expect(mocks.db.outboundEmailJob.findMany).not.toHaveBeenCalled();
  });
});
