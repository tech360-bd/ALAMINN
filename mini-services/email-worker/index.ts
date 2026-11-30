/**
 * Alaminn.info — email-worker (port 3002)
 *
 * Internal email delivery worker backed by the canonical durable
 * `OutboundEmailJob` Prisma state machine (`src/lib/email/queue.ts`).
 *
 * Security:
 *   - Binds to 127.0.0.1 by default (via `bun-shim`).
 *   - Rejects browser-originated requests and emits no CORS headers.
 *   - Requires `INTERNAL_SERVICE_SECRET` on `/queue`, `/send`, `/retry/*`,
 *     and `DELETE /queue/*` (closing the open SMTP/Resend relay).
 */

import { db } from "../../src/lib/db";
import { sendEmail as sendViaTransport } from "../../src/lib/email/transport";
import {
  dropOutboundEmailJob,
  enqueueOutboundEmail,
  processOutboundEmailJobs,
  retryOutboundEmailJob,
} from "../../src/lib/email/queue";
import {
  Bun_,
  internalJsonResponse,
  isBrowserOriginatedRequest,
  requireInternalServiceAuth,
  verifyInternalServiceRequest,
  type ServerLike,
} from "../_shared/bun-shim";

const SERVICE_NAME = "email-worker";
const DEFAULT_PORT = Number.parseInt(process.env.EMAIL_WORKER_PORT || "3002", 10) || 3002;
const TICK_INTERVAL_MS = Number.parseInt(process.env.EMAIL_WORKER_TICK_MS || "5000", 10) || 5000;

const startedAt = Date.now();

function uptimeSeconds(): number {
  return Math.round((Date.now() - startedAt) / 1000);
}

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return internalJsonResponse(SERVICE_NAME, body, status, extraHeaders);
}

function structuredLog(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    service: SERVICE_NAME,
    event,
    ...fields,
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

async function readJsonBody(req: Request): Promise<unknown | null> {
  try {
    const text = await req.text();
    if (!text) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function formatJob(job: {
  id: string;
  idempotencyKey: string;
  recipient: string;
  subject: string;
  reason: string | null;
  status: string;
  attempts: number;
  maxAttempts: number;
  createdAt: Date;
  nextAttemptAt: Date;
  lastAttemptAt: Date | null;
  sentAt: Date | null;
  provider: string | null;
  providerId: string | null;
  error: string | null;
}) {
  return {
    id: job.id,
    messageId: job.idempotencyKey,
    recipient: job.recipient,
    subject: job.subject,
    reason: job.reason,
    status: job.status,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    enqueuedAt: job.createdAt.toISOString(),
    nextAttemptAt: job.nextAttemptAt.toISOString(),
    lastAttemptAt: job.lastAttemptAt ? job.lastAttemptAt.toISOString() : null,
    sentAt: job.sentAt ? job.sentAt.toISOString() : null,
    provider: job.provider,
    providerId: job.providerId,
    error: job.error,
  };
}

function isValidEmailAddress(value: string): boolean {
  if (!value || value.length > 254) return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 32 || code === 127) return false;
  }
  const atIdx = value.indexOf("@");
  if (atIdx <= 0 || atIdx !== value.lastIndexOf("@")) return false;
  const domain = value.slice(atIdx + 1);
  const dotIdx = domain.lastIndexOf(".");
  return dotIdx > 0 && dotIdx < domain.length - 1;
}

async function handleEnqueue(req: Request): Promise<Response> {
  const body = (await readJsonBody(req)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ success: false, error: "Invalid JSON body" }, 400);
  }

  const idempotencyKey =
    typeof body.messageId === "string" && body.messageId.trim()
      ? body.messageId.trim()
      : typeof body.idempotencyKey === "string" && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim()
        : undefined;
  const recipient = typeof body.recipient === "string" ? body.recipient.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const html = typeof body.html === "string" ? body.html : null;
  const text =
    typeof body.text === "string"
      ? body.text
      : typeof body.body === "string"
        ? body.body
        : null;
  const reason = typeof body.reason === "string" ? body.reason : null;
  const meta =
    body.meta && typeof body.meta === "object" && !Array.isArray(body.meta)
      ? (body.meta as Record<string, unknown>)
      : null;

  if (!recipient || !isValidEmailAddress(recipient)) {
    return json({ success: false, error: "A valid 'recipient' email is required" }, 422);
  }
  if (!subject) {
    return json({ success: false, error: "'subject' is required" }, 422);
  }

  const { job, reused } = await enqueueOutboundEmail({
    idempotencyKey,
    recipient,
    subject,
    html: html ?? `<p>${(text ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</p>`,
    text: text ?? "",
    reason,
    meta,
    triggeredBy: "email-worker.api",
  });

  return json({ success: true, data: formatJob(job), reused }, reused ? 200 : 202);
}

async function handleListQueue(): Promise<Response> {
  const [pending, sending, recent] = await Promise.all([
    db.outboundEmailJob.findMany({
      where: { status: "pending" },
      orderBy: { nextAttemptAt: "asc" },
      take: 100,
    }),
    db.outboundEmailJob.findMany({
      where: { status: "sending" },
      orderBy: { updatedAt: "desc" },
      take: 50,
    }),
    db.outboundEmailJob.findMany({
      where: { status: { in: ["sent", "dead_letter", "dropped"] } },
      orderBy: { updatedAt: "desc" },
      take: 50,
    }),
  ]);

  return json({
    success: true,
    data: {
      pendingCount: pending.length,
      sendingCount: sending.length,
      pending: pending.map(formatJob),
      sending: sending.map(formatJob),
      recent: recent.map(formatJob),
    },
  });
}

async function handleManualRetry(messageId: string): Promise<Response> {
  const job = await retryOutboundEmailJob(messageId);
  if (!job) {
    return json({ success: false, error: "Not found", messageId }, 404);
  }
  return json({ success: true, data: formatJob(job), message: "Retry scheduled immediately" });
}

async function handleDrop(messageId: string): Promise<Response> {
  const job = await dropOutboundEmailJob(messageId);
  if (!job) {
    return json({ success: false, error: "Not found", messageId }, 404);
  }
  return json({ success: true, message: "Item dropped", messageId: job.idempotencyKey });
}

async function handleSend(req: Request): Promise<Response> {
  const body = (await readJsonBody(req)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ success: false, error: "Invalid JSON body" }, 400);
  }
  const to = typeof body.to === "string" ? body.to.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const html = typeof body.html === "string" ? body.html : undefined;
  const text = typeof body.text === "string" ? body.text : undefined;

  if (!to || !isValidEmailAddress(to)) {
    return json({ success: false, error: "A valid 'to' address is required" }, 422);
  }
  if (!subject) {
    return json({ success: false, error: "'subject' is required" }, 422);
  }
  if (!html && !text) {
    return json({ success: false, error: "Either 'html' or 'text' is required" }, 422);
  }

  const result = await sendViaTransport({
    to,
    subject,
    html: html ?? (text || ""),
    text: text ?? "",
  });
  if (result.success) {
    return json({
      success: true,
      data: {
        to,
        subject,
        provider: result.provider,
        messageId: result.messageId ?? null,
        simulated: result.provider === "console",
      },
    });
  }
  return json({ success: false, error: result.error ?? "Delivery failed", provider: result.provider }, 502);
}

async function handleHealth(req: Request): Promise<Response> {
  const isAuthed = verifyInternalServiceRequest(req).ok;
  if (!isAuthed) {
    return json({
      status: "ok",
      service: SERVICE_NAME,
      uptime: uptimeSeconds(),
      timestamp: new Date().toISOString(),
    });
  }

  const [pending, sending, sent, deadLetter] = await Promise.all([
    db.outboundEmailJob.count({ where: { status: "pending" } }),
    db.outboundEmailJob.count({ where: { status: "sending" } }),
    db.outboundEmailJob.count({ where: { status: "sent" } }),
    db.outboundEmailJob.count({ where: { status: "dead_letter" } }),
  ]);

  return json({
    status: "ok",
    service: SERVICE_NAME,
    uptime: uptimeSeconds(),
    pending,
    sending,
    sent,
    deadLetter,
    timestamp: new Date().toISOString(),
  });
}

export async function router(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const { pathname } = url;
  const method = req.method.toUpperCase();

  if (isBrowserOriginatedRequest(req) || method === "OPTIONS") {
    return json(
      { success: false, error: "Browser-originated requests to internal services are forbidden." },
      403,
    );
  }

  if (pathname === "/health" && method === "GET") return handleHealth(req);

  const authErr = requireInternalServiceAuth(req, SERVICE_NAME);
  if (authErr) return authErr;

  if (pathname === "/queue" && method === "GET") return handleListQueue();
  if (pathname === "/queue" && method === "POST") return handleEnqueue(req);
  if (pathname === "/send" && method === "POST") return handleSend(req);

  const retryMatch = pathname.match(/^\/retry\/([^/]+)$/);
  if (retryMatch && method === "POST") return handleManualRetry(decodeURIComponent(retryMatch[1]));

  const dropMatch = pathname.match(/^\/queue\/([^/]+)$/);
  if (dropMatch && method === "DELETE") return handleDrop(decodeURIComponent(dropMatch[1]));

  return json({ success: false, error: "Not found", path: pathname, method }, 404);
}

export async function startEmailWorker(
  port = DEFAULT_PORT,
  hostname?: string,
): Promise<ServerLike> {
  const server = await Bun_.serve({
    port,
    hostname,
    fetch(req) {
      return router(req).catch((err: unknown) => {
        const errorId = `err_${Date.now().toString(36)}`;
        structuredLog("error", "request.unhandled", {
          errorId,
          message: err instanceof Error ? err.message : String(err),
        });
        return json({ success: false, error: "Internal server error", errorId }, 500);
      });
    },
  });
  structuredLog("info", "service.started", {
    hostname: server.hostname,
    port: server.port,
    pid: process.pid,
  });
  return server;
}

if (process.env.MINI_SERVICE_NO_LISTEN !== "1") {
  const server = await startEmailWorker();
  const timer = setInterval(() => {
    void processOutboundEmailJobs({ workerId: `${SERVICE_NAME}:${process.pid}` }).catch((err) => {
      structuredLog("error", "queue.tick_failed", {
        message: err instanceof Error ? err.message : String(err),
      });
    });
  }, TICK_INTERVAL_MS);
  console.log(`[${SERVICE_NAME}] listening on ${server.hostname}:${server.port}`);

  const shutdown = (signal: string) => {
    clearInterval(timer);
    structuredLog("info", "service.stopping", { signal });
    server.stop(true);
    process.exit(0);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
