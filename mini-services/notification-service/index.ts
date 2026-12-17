/**
 * Alaminn.info — notification-service (port 3005)
 *
 * Internal notification ingestion service.
 *
 * Security:
 *   - Binds to 127.0.0.1 by default (via `bun-shim`).
 *   - Rejects browser-originated requests and emits no CORS headers.
 *   - Requires `INTERNAL_SERVICE_SECRET` on `/notify` and `/notifications`.
 */

import { loadEnvConfig } from "../../src/lib/load-env";
loadEnvConfig();

import { randomBytes } from "node:crypto";
import {
  Bun_,
  internalJsonResponse,
  isBrowserOriginatedRequest,
  requireInternalServiceAuth,
  verifyInternalServiceRequest,
  type ServerLike,
} from "../_shared/bun-shim";

const SERVICE_NAME = "notification-service";
const DEFAULT_PORT =
  Number.parseInt(process.env.NOTIFICATION_SERVICE_PORT || "3005", 10) || 3005;
const MAX_LOG_SIZE = 1000;

interface NotificationRecord {
  id: string;
  type: string;
  recipient: string;
  subject: string;
  message: string;
  meta: Record<string, unknown> | null;
  receivedAt: string;
}

const startedAt = Date.now();
const log: NotificationRecord[] = [];

function uptimeSeconds(): number {
  return Math.round((Date.now() - startedAt) / 1000);
}

function genId(): string {
  return `ntf_${Date.now().toString(36)}_${randomBytes(6).toString("hex")}`;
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

function pushNotification(n: NotificationRecord): void {
  log.push(n);
  while (log.length > MAX_LOG_SIZE) {
    log.shift();
  }
}

async function handleNotify(req: Request): Promise<Response> {
  const body = (await readJsonBody(req)) as Partial<NotificationRecord> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ success: false, error: "Invalid JSON body" }, 400);
  }

  const type = typeof body.type === "string" ? body.type.slice(0, 80) : "generic";
  const recipient = typeof body.recipient === "string" ? body.recipient.slice(0, 320) : "";
  const subject = typeof body.subject === "string" ? body.subject.slice(0, 300) : "";
  const message = typeof body.message === "string" ? body.message.slice(0, 10_000) : "";
  const meta =
    body.meta && typeof body.meta === "object" && !Array.isArray(body.meta)
      ? (body.meta as Record<string, unknown>)
      : null;

  if (!recipient && !message) {
    return json({ success: false, error: "At least 'recipient' or 'message' is required" }, 422);
  }

  const record: NotificationRecord = {
    id: genId(),
    type,
    recipient,
    subject,
    message,
    meta,
    receivedAt: new Date().toISOString(),
  };
  pushNotification(record);

  structuredLog("info", "notify.received", {
    id: record.id,
    type,
  });

  return json({ success: true, data: { id: record.id, receivedAt: record.receivedAt } }, 202);
}

function handleListNotifications(url: URL, typeOverride?: string): Response {
  const typeFilter = typeOverride || url.searchParams.get("type");
  const limitParam = url.searchParams.get("limit");
  let items = log.slice();
  if (typeFilter) {
    items = items.filter((n) => n.type === typeFilter);
  }
  const limit = limitParam ? Math.min(Math.max(parseInt(limitParam, 10) || 100, 1), 1000) : 1000;
  items = items.slice(-limit);
  return json({
    success: true,
    data: {
      count: items.length,
      totalStored: log.length,
      capacity: MAX_LOG_SIZE,
      items,
    },
  });
}

function handleHealth(req: Request): Response {
  const isAuthed = verifyInternalServiceRequest(req).ok;
  return json({
    status: "ok",
    service: SERVICE_NAME,
    uptime: uptimeSeconds(),
    ...(isAuthed ? { count: log.length, capacity: MAX_LOG_SIZE } : {}),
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

  if (pathname === "/notify" && method === "POST") return handleNotify(req);
  if (pathname === "/notifications" && method === "GET") return handleListNotifications(url);

  const byType = pathname.match(/^\/notifications\/([^/]+)$/);
  if (byType && method === "GET") {
    let decodedType: string;
    try {
      decodedType = decodeURIComponent(byType[1]);
    } catch {
      return json({ success: false, error: "Malformed notification type parameter" }, 400);
    }
    return handleListNotifications(url, decodedType);
  }

  return json({ success: false, error: "Not found", path: pathname, method }, 404);
}

export async function startNotificationService(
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
    maxLogSize: MAX_LOG_SIZE,
  });
  return server;
}

if (process.env.MINI_SERVICE_NO_LISTEN !== "1" && !process.env.VITEST) {
  const server = await startNotificationService();
  console.log(`[${SERVICE_NAME}] listening on ${server.hostname}:${server.port}`);

  process.on("SIGTERM", () => {
    structuredLog("info", "service.stopping", { signal: "SIGTERM" });
    server.stop(true);
    process.exit(0);
  });
  process.on("SIGINT", () => {
    structuredLog("info", "service.stopping", { signal: "SIGINT" });
    server.stop(true);
    process.exit(0);
  });
}
