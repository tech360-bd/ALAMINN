import { randomUUID } from "node:crypto";
import { hashSync } from "bcryptjs";
import { describe, expect, it } from "vitest";

import { apiBase, requireDisposableApi } from "../fixtures/api-target";
import { openDisposableSqlite } from "../fixtures/disposable-sqlite";

requireDisposableApi();

describe("admin email queue against the disposable application", () => {
  it("lets operators with email.send list, retry and drop jobs, and refuses everyone else", async () => {
    const sql = openDisposableSqlite();
    const suffix = randomUUID();
    const ownerId = `owner-${suffix}`;
    const viewerId = `viewer-${suffix}`;
    const password = "Operator-password-123!";
    const hash = hashSync(password, 12);
    const now = new Date().toISOString();
    const deadId = `job-dead-${suffix}`;
    const sentId = `job-sent-${suffix}`;
    const deadKey = `dead-${suffix}`;
    const address = "198.51.100.91";

    const call = (
      path: string,
      options: { method?: string; body?: object; cookie?: string } = {},
    ) =>
      fetch(`${apiBase}${path}`, {
        method: options.method ?? "GET",
        redirect: "manual",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": address,
          origin: new URL(apiBase).origin,
          ...(options.cookie ? { cookie: options.cookie } : {}),
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
        signal: AbortSignal.timeout(30_000),
      });

    try {
      const insertUser = sql.prepare(
        'INSERT INTO "User" (id,email,name,role,status,passwordHash,updatedAt) VALUES (?,?,?,?,?,?,?)',
      );
      insertUser.run(ownerId, `${ownerId}@example.invalid`, "Owner", "OWNER", "active", hash, now);
      insertUser.run(viewerId, `${viewerId}@example.invalid`, "Viewer", "VIEWER", "active", hash, now);

      const insertJob = sql.prepare(
        "INSERT INTO OutboundEmailJob (id,idempotencyKey,recipient,subject,html,text,templateKey,status,attempts,maxAttempts,nextAttemptAt,error,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      );
      insertJob.run(
        deadId,
        deadKey,
        `queued-${suffix}@example.invalid`,
        "Reset your password",
        '<p><a href="https://alaminn.info/admin/reset-password?token=SECRET-RESET-TOKEN">Reset</a></p>',
        "Reset link: https://alaminn.info/admin/reset-password?token=SECRET-RESET-TOKEN",
        "passwordReset",
        "dead_letter",
        5,
        5,
        now,
        "smtp 550",
        now,
        now,
      );
      insertJob.run(
        sentId,
        `sent-${suffix}`,
        `delivered-${suffix}@example.invalid`,
        "Welcome",
        "<p>hi</p>",
        "hi",
        "newsletterWelcome",
        "sent",
        1,
        5,
        now,
        null,
        now,
        now,
      );

      expect((await call("/api/v1/admin/email-queue")).status).toBe(401);

      const login = async (id: string) => {
        const response = await call("/api/v1/auth/login", {
          method: "POST",
          body: { email: `${id}@example.invalid`, password },
        });
        expect(response.status).toBe(200);
        const cookie = response.headers.getSetCookie().find((value) => value.startsWith("auth_token="));
        expect(cookie).toBeTruthy();
        return cookie!.split(";")[0];
      };
      const owner = await login(ownerId);
      const viewer = await login(viewerId);

      // A viewer does not hold email.send.
      expect((await call("/api/v1/admin/email-queue", { cookie: viewer })).status).toBe(403);
      expect(
        (await call("/api/v1/admin/email-queue", { method: "POST", cookie: viewer, body: { action: "drop", id: deadId } })).status,
      ).toBe(403);

      const list = await call(`/api/v1/admin/email-queue?q=${encodeURIComponent(suffix)}`, { cookie: owner });
      expect(list.status).toBe(200);
      const body = (await list.json()) as {
        data: Record<string, unknown>[];
        meta: { total: number; counts: Record<string, number> };
      };
      expect(body.data.map((job) => job.id).sort()).toEqual([deadId, sentId].sort());
      expect(body.meta.total).toBe(2);
      expect(body.meta.counts).toMatchObject({ dead_letter: 1, sent: 1 });
      // Rendered bodies (reset links, one-time codes) never leave the queue.
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain("SECRET-RESET-TOKEN");
      expect(body.data.every((job) => !("html" in job) && !("text" in job) && !("meta" in job))).toBe(true);

      const filtered = await call(`/api/v1/admin/email-queue?status=dead_letter&q=${encodeURIComponent(suffix)}`, { cookie: owner });
      expect(filtered.status).toBe(200);
      expect(((await filtered.json()) as { data: { id: string }[] }).data.map((job) => job.id)).toEqual([deadId]);

      // Retry by idempotency key.
      const retried = await call("/api/v1/admin/email-queue", {
        method: "POST",
        cookie: owner,
        body: { action: "retry", id: deadKey },
      });
      expect(retried.status).toBe(200);
      expect(((await retried.json()) as { data: Record<string, unknown> }).data).toMatchObject({
        id: deadId,
        status: "pending",
        attempts: 0,
      });

      // A delivered job cannot be retried.
      expect(
        (await call("/api/v1/admin/email-queue", { method: "POST", cookie: owner, body: { action: "retry", id: sentId } })).status,
      ).toBe(409);

      const dropped = await call("/api/v1/admin/email-queue", {
        method: "POST",
        cookie: owner,
        body: { action: "drop", id: deadId },
      });
      expect(dropped.status).toBe(200);
      expect(((await dropped.json()) as { data: { status: string } }).data.status).toBe("dropped");

      // Validation and missing rows.
      expect(
        (await call("/api/v1/admin/email-queue", { method: "POST", cookie: owner, body: { action: "explode", id: deadId } })).status,
      ).toBe(400);
      expect(
        (await call("/api/v1/admin/email-queue", { method: "POST", cookie: owner, body: { action: "retry", id: `missing-${suffix}` } })).status,
      ).toBe(404);

      const row = sql.prepare("SELECT status, attempts, error FROM OutboundEmailJob WHERE id=?").get(deadId) as Record<string, unknown>;
      expect(row).toMatchObject({ status: "dropped", attempts: 0, error: "dropped_by_operator" });

      const audit = sql
        .prepare('SELECT action FROM "AuditLog" WHERE resource=? AND resourceId=? ORDER BY rowid')
        .all("OutboundEmailJob", deadId) as { action: string }[];
      expect(audit.map((entry) => entry.action)).toEqual(["email_queue.retry", "email_queue.drop"]);
    } finally {
      sql.prepare('DELETE FROM "AuditLog" WHERE actorId IN (?,?)').run(ownerId, viewerId);
      sql.prepare('DELETE FROM "AuditLog" WHERE resource=? AND resourceId IN (?,?)').run("OutboundEmailJob", deadId, sentId);
      sql.prepare('DELETE FROM "AdminSession" WHERE userId IN (?,?)').run(ownerId, viewerId);
      sql.prepare("DELETE FROM OutboundEmailJob WHERE id IN (?,?)").run(deadId, sentId);
      sql.prepare('DELETE FROM "User" WHERE id IN (?,?)').run(ownerId, viewerId);
      sql.close();
    }
  }, 120_000);

  it("records a transactional email in the queue when the first delivery attempt fails", async () => {
    const sql = openDisposableSqlite();
    const email = `queue-${randomUUID()}@example.invalid`;

    try {
      const response = await fetch(`${apiBase}/api/v1/newsletter`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.92" },
        body: JSON.stringify({ email, name: "Queue fixture", consent: true }),
        signal: AbortSignal.timeout(30_000),
      });
      expect(response.status).toBe(200);

      // No SMTP server is listening for this file, so the inline attempt
      // fails. The job must already exist and stay pending for the worker.
      const read = () =>
        sql
          .prepare(
            "SELECT id, status, attempts, templateKey, error, html FROM OutboundEmailJob WHERE recipient=?",
          )
          .get(email) as { id: string; status: string; attempts: number; templateKey: string; error: string | null; html: string } | undefined;

      let job = read();
      for (let i = 0; i < 40 && !job; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        job = read();
      }

      expect(job).toBeDefined();
      expect(job!.templateKey).toBe("newsletterVerification");
      expect(job!.status).toBe("pending");
      expect(job!.attempts).toBe(1);
      expect(job!.error).toBeTruthy();
      // The rendered message is stored, so the worker can deliver it later.
      expect(job!.html).toContain("/api/v1/newsletter/verify?token=");

      const subscriber = sql.prepare("SELECT id FROM NewsletterSubscriber WHERE email=?").get(email) as { id: string };
      sql.prepare('DELETE FROM "AuditLog" WHERE resource=? AND resourceId=?').run("newsletter", subscriber.id);
      sql.prepare('DELETE FROM "AuditLog" WHERE resource=? AND resourceId=?').run("email", "newsletterVerification");
      sql.prepare("DELETE FROM OutboundEmailJob WHERE id=?").run(job!.id);
      sql.prepare("DELETE FROM NewsletterSubscriber WHERE id=?").run(subscriber.id);
    } finally {
      sql.prepare("DELETE FROM OutboundEmailJob WHERE recipient=?").run(email);
      sql.prepare("DELETE FROM NewsletterSubscriber WHERE email=?").run(email);
      sql.close();
    }
  }, 60_000);
});
