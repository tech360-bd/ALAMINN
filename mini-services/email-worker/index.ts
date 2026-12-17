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

import { loadEnvConfig } from "../../src/lib/load-env";
loadEnvConfig();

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

export const MAX_RAW_EMAIL_INPUT_LENGTH = 320;
export const MAX_EMAIL_ADDRESS_LENGTH = 254;
export const MAX_SUBJECT_LENGTH = 500;
export const MAX_BODY_TEXT_LENGTH = 262_144;
export const MAX_IDEMPOTENCY_KEY_LENGTH = 191;
export const MAX_REASON_LENGTH = 1_000;

/**
 * Bounded, regex-free RFC 5321/5322 email validator.
 * Enforces hard input length limits BEFORE trimming or scanning so pathological
 * inputs (e.g. `'!@!.' + '!.' * 100_000` or multi-megabyte strings) terminate
 * in O(1) without catastrophic regex backtracking.
 */
export function validateBoundedEmailAddress(
  raw: unknown,
): { valid: true; email: string } | { valid: false; reason: string } {
  if (typeof raw !== "string") {
    return { valid: false, reason: "non_string" };
  }
  if (raw.length === 0 || raw.length > MAX_RAW_EMAIL_INPUT_LENGTH) {
    return { valid: false, reason: "exceeds_max_length" };
  }
  const email = raw.trim();
  if (email.length < 3 || email.length > MAX_EMAIL_ADDRESS_LENGTH) {
    return { valid: false, reason: "invalid_length" };
  }

  let atIdx = -1;
  for (let i = 0; i < email.length; i++) {
    const code = email.charCodeAt(i);
    // Reject ASCII control chars, whitespace, DEL, non-ASCII, and header/delimiter chars
    if (
      code <= 32 ||
      code >= 127 ||
      code === 34 || // "
      code === 44 || // ,
      code === 59 || // ;
      code === 60 || // <
      code === 62 || // >
      code === 92 // \
    ) {
      return { valid: false, reason: "disallowed_character" };
    }
    if (code === 64) {
      if (atIdx !== -1) {
        return { valid: false, reason: "multiple_at_symbols" };
      }
      atIdx = i;
    }
  }

  // RFC 5321 local-part: 1..64 octets, no leading/trailing/consecutive dots
  if (atIdx <= 0 || atIdx > 64) {
    return { valid: false, reason: "invalid_local_part_length" };
  }
  if (email.charCodeAt(0) === 46 || email.charCodeAt(atIdx - 1) === 46) {
    return { valid: false, reason: "local_part_boundary_dot" };
  }
  for (let i = 1; i < atIdx; i++) {
    if (email.charCodeAt(i) === 46 && email.charCodeAt(i - 1) === 46) {
      return { valid: false, reason: "local_part_consecutive_dots" };
    }
  }

  // Domain part: 3..253 chars, >= 2 labels, each label 1..63 [A-Za-z0-9-] without boundary '-'
  const domain = email.slice(atIdx + 1);
  if (domain.length < 3 || domain.length > 253) {
    return { valid: false, reason: "invalid_domain_length" };
  }

  const labels = domain.split(".");
  if (labels.length < 2) {
    return { valid: false, reason: "missing_domain_tld" };
  }

  for (let l = 0; l < labels.length; l++) {
    const label = labels[l];
    if (label.length === 0 || label.length > 63) {
      return { valid: false, reason: "invalid_domain_label_length" };
    }
    if (label.charCodeAt(0) === 45 || label.charCodeAt(label.length - 1) === 45) {
      return { valid: false, reason: "domain_label_boundary_hyphen" };
    }
    for (let i = 0; i < label.length; i++) {
      const code = label.charCodeAt(i);
      const isDigit = code >= 48 && code <= 57;
      const isUpper = code >= 65 && code <= 90;
      const isLower = code >= 97 && code <= 122;
      const isHyphen = code === 45;
      if (!isDigit && !isUpper && !isLower && !isHyphen) {
        return { valid: false, reason: "invalid_domain_character" };
      }
    }
  }

  const tld = labels[labels.length - 1];
  if (tld.length < 2) {
    return { valid: false, reason: "invalid_tld_length" };
  }
  let tldHasAlpha = false;
  for (let i = 0; i < tld.length; i++) {
    const code = tld.charCodeAt(i);
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      tldHasAlpha = true;
      break;
    }
  }
  if (!tldHasAlpha) {
    return { valid: false, reason: "numeric_only_tld" };
  }

  return { valid: true, email };
}

export function validateHeaderSafeSubject(
  raw: unknown,
): { valid: true; subject: string } | { valid: false; reason: string } {
  if (typeof raw !== "string") {
    return { valid: false, reason: "non_string" };
  }
  if (raw.length === 0 || raw.length > MAX_SUBJECT_LENGTH + 32) {
    return { valid: false, reason: "exceeds_max_length" };
  }
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code === 0 || code === 10 || code === 13) {
      return { valid: false, reason: "header_injection_char" };
    }
  }
  const subject = raw.trim();
  if (subject.length === 0 || subject.length > MAX_SUBJECT_LENGTH) {
    return { valid: false, reason: "invalid_length" };
  }
  return { valid: true, subject };
}

function escapeHtmlLinear(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    if (ch === 38) out += "&amp;";
    else if (ch === 60) out += "&lt;";
    else if (ch === 62) out += "&gt;";
    else out += input[i];
  }
  return out;
}

function extractSinglePathSegment(pathname: string, prefix: string): string | null {
  if (pathname.length <= prefix.length || pathname.length > 512) return null;
  if (!pathname.startsWith(prefix)) return null;
  const rawSeg = pathname.slice(prefix.length);
  if (rawSeg.length === 0 || rawSeg.length > MAX_IDEMPOTENCY_KEY_LENGTH || rawSeg.includes("/")) {
    return null;
  }
  try {
    const decoded = decodeURIComponent(rawSeg);
    if (!decoded || decoded.length > MAX_IDEMPOTENCY_KEY_LENGTH || decoded.includes("/")) {
      return null;
    }
    for (let i = 0; i < decoded.length; i++) {
      const code = decoded.charCodeAt(i);
      if (code <= 31 || code === 127) return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

async function handleEnqueue(req: Request): Promise<Response> {
  const body = (await readJsonBody(req)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ success: false, error: "Invalid JSON body" }, 400);
  }

  const rawKey =
    typeof body.messageId === "string"
      ? body.messageId
      : typeof body.idempotencyKey === "string"
        ? body.idempotencyKey
        : undefined;
  if (rawKey !== undefined && rawKey.length > MAX_IDEMPOTENCY_KEY_LENGTH + 16) {
    return json({ success: false, error: "'idempotencyKey' exceeds maximum length" }, 422);
  }
  const idempotencyKey = rawKey?.trim() ? rawKey.trim() : undefined;
  if (idempotencyKey && idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    return json({ success: false, error: "'idempotencyKey' exceeds maximum length" }, 422);
  }

  // Finding 1.2: Independent bounded validation on /queue recipient
  const recipientCheck = validateBoundedEmailAddress(body.recipient);
  if (!recipientCheck.valid) {
    return json({ success: false, error: "A valid 'recipient' email is required" }, 422);
  }
  const subjectCheck = validateHeaderSafeSubject(body.subject);
  if (!subjectCheck.valid) {
    return json({ success: false, error: "'subject' is required and must be <= 500 single-line chars" }, 422);
  }

  const html = typeof body.html === "string" ? body.html : null;
  const text =
    typeof body.text === "string"
      ? body.text
      : typeof body.body === "string"
        ? body.body
        : null;
  if (
    (html !== null && html.length > MAX_BODY_TEXT_LENGTH) ||
    (text !== null && text.length > MAX_BODY_TEXT_LENGTH)
  ) {
    return json({ success: false, error: "Email body exceeds maximum permitted length" }, 422);
  }

  const reason = typeof body.reason === "string" ? body.reason : null;
  if (reason !== null && reason.length > MAX_REASON_LENGTH) {
    return json({ success: false, error: "'reason' exceeds maximum permitted length" }, 422);
  }
  const meta =
    body.meta && typeof body.meta === "object" && !Array.isArray(body.meta)
      ? (body.meta as Record<string, unknown>)
      : null;

  const { job, reused } = await enqueueOutboundEmail({
    idempotencyKey,
    recipient: recipientCheck.email,
    subject: subjectCheck.subject,
    html: html ?? `<p>${escapeHtmlLinear(text ?? "")}</p>`,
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

  // Finding 1.3: Independent bounded validation on /send `to` and `subject` BEFORE trimming
  const toCheck = validateBoundedEmailAddress(body.to);
  if (!toCheck.valid) {
    return json({ success: false, error: "A valid 'to' address is required" }, 422);
  }
  const subjectCheck = validateHeaderSafeSubject(body.subject);
  if (!subjectCheck.valid) {
    return json({ success: false, error: "'subject' is required and must be <= 500 single-line chars" }, 422);
  }

  const html = typeof body.html === "string" ? body.html : undefined;
  const text = typeof body.text === "string" ? body.text : undefined;
  if (!html && !text) {
    return json({ success: false, error: "Either 'html' or 'text' is required" }, 422);
  }
  if (
    (html !== undefined && html.length > MAX_BODY_TEXT_LENGTH) ||
    (text !== undefined && text.length > MAX_BODY_TEXT_LENGTH)
  ) {
    return json({ success: false, error: "Email body exceeds maximum permitted length" }, 422);
  }

  const result = await sendViaTransport({
    to: toCheck.email,
    subject: subjectCheck.subject,
    html: html ?? (text || ""),
    text: text ?? "",
  });
  if (result.success) {
    return json({
      success: true,
      data: {
        to: toCheck.email,
        subject: subjectCheck.subject,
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

  if (method === "POST" && pathname.startsWith("/retry/")) {
    const retryId = extractSinglePathSegment(pathname, "/retry/");
    if (!retryId) return json({ success: false, error: "Invalid message identifier" }, 400);
    return handleManualRetry(retryId);
  }

  if (method === "DELETE" && pathname.startsWith("/queue/")) {
    const dropId = extractSinglePathSegment(pathname, "/queue/");
    if (!dropId) return json({ success: false, error: "Invalid message identifier" }, 400);
    return handleDrop(dropId);
  }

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

if (process.env.MINI_SERVICE_NO_LISTEN !== "1" && !process.env.VITEST) {
  const server = await startEmailWorker();
  let tickInFlight = false;
  const timer = setInterval(() => {
    if (tickInFlight) return;
    tickInFlight = true;
    void processOutboundEmailJobs({ workerId: `${SERVICE_NAME}:${process.pid}` })
      .catch((err) => {
        structuredLog("error", "queue.tick_failed", {
          message: err instanceof Error ? err.message : String(err),
        });
      })
      .finally(() => {
        tickInFlight = false;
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
