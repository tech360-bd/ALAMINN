/**
 * Alaminn.info — health-monitor (port 3004)
 *
 * Internal mesh health monitor.
 *
 * Security:
 *   - Binds to 127.0.0.1 by default (via `bun-shim`).
 *   - Rejects browser-originated requests and emits no CORS headers.
 *   - Requires `INTERNAL_SERVICE_SECRET` on `/status` and `/metrics` and
 *     includes `x-internal-service-secret` when probing sibling services.
 */

import { loadEnvConfig } from "../../src/lib/load-env";
loadEnvConfig();

import {
  Bun_,
  internalJsonResponse,
  isBrowserOriginatedRequest,
  requireInternalServiceAuth,
  type ServerLike,
} from "../_shared/bun-shim";

const SERVICE_NAME = "health-monitor";
const DEFAULT_PORT =
  Number.parseInt(process.env.HEALTH_MONITOR_PORT || "3004", 10) || 3004;
const CHECK_INTERVAL_MS = 30_000;
const HISTORY_LIMIT = 100;

interface Target {
  key: "main" | "notification" | "emailWorker" | "auditWorker";
  label: string;
  url: string;
  internal: boolean;
}

function resolveTargets(): Target[] {
  const mainPort = Number.parseInt(process.env.MAIN_APP_PORT || process.env.PORT || "3056", 10) || 3056;
  const emailPort = Number.parseInt(process.env.EMAIL_WORKER_PORT || "3002", 10) || 3002;
  const auditPort = Number.parseInt(process.env.AUDIT_WORKER_PORT || "3003", 10) || 3003;
  const notifPort = Number.parseInt(process.env.NOTIFICATION_SERVICE_PORT || "3005", 10) || 3005;
  return [
    { key: "main", label: "Next.js main app", url: `http://127.0.0.1:${mainPort}/api/health`, internal: false },
    { key: "notification", label: "notification-service", url: `http://127.0.0.1:${notifPort}/health`, internal: true },
    { key: "emailWorker", label: "email-worker", url: `http://127.0.0.1:${emailPort}/health`, internal: true },
    { key: "auditWorker", label: "audit-worker", url: `http://127.0.0.1:${auditPort}/health`, internal: true },
  ];
}

interface TargetResult {
  key: Target["key"];
  label: string;
  url: string;
  status: "up" | "down";
  httpStatus: number | null;
  responseTimeMs: number | null;
  error: string | null;
  checkedAt: string;
}

interface CheckRound {
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  results: TargetResult[];
  anyDown: boolean;
}

const startedAt = Date.now();
let checkCount = 0;
let lastCheckAt: string | null = null;
const latestByTarget: Record<string, TargetResult> = {};
const history: CheckRound[] = [];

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

async function pingTarget(target: Target): Promise<TargetResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const headers: Record<string, string> = {
      "User-Agent": "alaminn-health-monitor/1.0",
    };
    const internalSecret = process.env.INTERNAL_SERVICE_SECRET?.trim();
    if (target.internal && internalSecret) {
      headers["x-internal-service-secret"] = internalSecret;
    }
    const res = await fetch(target.url, {
      method: "GET",
      signal: controller.signal,
      headers,
      redirect: "manual",
    });
    await res.text().catch(() => "");
    const responseTimeMs = Date.now() - started;
    const ok = res.status >= 200 && res.status < 400;
    return {
      key: target.key,
      label: target.label,
      url: target.url,
      status: ok ? "up" : "down",
      httpStatus: res.status,
      responseTimeMs,
      error: ok ? null : `HTTP ${res.status}`,
      checkedAt,
    };
  } catch (err) {
    return {
      key: target.key,
      label: target.label,
      url: target.url,
      status: "down",
      httpStatus: null,
      responseTimeMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
      checkedAt,
    };
  } finally {
    clearTimeout(timeout);
  }
}

let checkInFlight = false;

export async function runCheckRound(): Promise<void> {
  if (checkInFlight) return;
  checkInFlight = true;
  try {
    const targets = resolveTargets();
    const startedAtIso = new Date().toISOString();
    const started = Date.now();
    const results = await Promise.all(targets.map(pingTarget));
    const finished = Date.now();
    const finishedAtIso = new Date().toISOString();
    const anyDown = results.some((r) => r.status === "down");

    for (const r of results) {
      latestByTarget[r.key] = r;
    }

    const round: CheckRound = {
      startedAt: startedAtIso,
      finishedAt: finishedAtIso,
      durationMs: finished - started,
      results,
      anyDown,
    };
    history.push(round);
    while (history.length > HISTORY_LIMIT) history.shift();

    checkCount += 1;
    lastCheckAt = finishedAtIso;
  } finally {
    checkInFlight = false;
  }
}

function handleStatus(port: number): Response {
  const targets = resolveTargets();
  const out: Record<string, unknown> = {};
  for (const t of targets) {
    const r = latestByTarget[t.key];
    out[t.key] = r ?? {
      status: "unknown",
      label: t.label,
      url: t.url,
      httpStatus: null,
      responseTimeMs: null,
      error: "No check has run yet",
      checkedAt: null,
    };
  }
  return json({
    success: true,
    data: {
      ...out,
      self: { status: "up", url: `http://127.0.0.1:${port}/health`, checkedAt: new Date().toISOString() },
    },
    lastCheckAt,
    checkCount,
    timestamp: new Date().toISOString(),
  });
}

function handleHealth(): Response {
  return json({
    status: "ok",
    service: SERVICE_NAME,
    uptime: uptimeSeconds(),
    checkCount,
    lastCheckAt,
    timestamp: new Date().toISOString(),
  });
}

function handleMetrics(): Response {
  const targets = resolveTargets();
  const perTarget: Record<
    string,
    {
      up: number;
      down: number;
      lastStatus: string | null;
      lastResponseTimeMs: number | null;
      lastCheckedAt: string | null;
    }
  > = {};
  for (const t of targets) {
    let up = 0;
    let down = 0;
    let lastStatus: string | null = null;
    let lastResponseTimeMs: number | null = null;
    let lastCheckedAt: string | null = null;
    for (const round of history) {
      const r = round.results.find((x) => x.key === t.key);
      if (!r) continue;
      if (r.status === "up") up += 1;
      else down += 1;
      lastStatus = r.status;
      lastResponseTimeMs = r.responseTimeMs;
      lastCheckedAt = r.checkedAt;
    }
    perTarget[t.key] = { up, down, lastStatus, lastResponseTimeMs, lastCheckedAt };
  }
  return json({
    success: true,
    data: {
      uptime: uptimeSeconds(),
      checkCount,
      lastCheckAt,
      intervalMs: CHECK_INTERVAL_MS,
      historySize: history.length,
      historyLimit: HISTORY_LIMIT,
      perTarget,
    },
    timestamp: new Date().toISOString(),
  });
}

export async function router(req: Request, port = DEFAULT_PORT): Promise<Response> {
  const url = new URL(req.url);
  const { pathname } = url;
  const method = req.method.toUpperCase();

  if (isBrowserOriginatedRequest(req) || method === "OPTIONS") {
    return json(
      { success: false, error: "Browser-originated requests to internal services are forbidden." },
      403,
    );
  }

  if (pathname === "/health" && method === "GET") return handleHealth();

  const authErr = requireInternalServiceAuth(req, SERVICE_NAME);
  if (authErr) return authErr;

  if (pathname === "/status" && method === "GET") return handleStatus(port);
  if (pathname === "/metrics" && method === "GET") return handleMetrics();

  return json({ success: false, error: "Not found", path: pathname, method }, 404);
}

export async function startHealthMonitor(
  port = DEFAULT_PORT,
  hostname?: string,
): Promise<ServerLike> {
  let activePort = port;
  const server = await Bun_.serve({
    port,
    hostname,
    fetch(req) {
      return router(req, activePort).catch((err: unknown) => {
        const errorId = `err_${Date.now().toString(36)}`;
        structuredLog("error", "request.unhandled", {
          errorId,
          message: err instanceof Error ? err.message : String(err),
        });
        return json({ success: false, error: "Internal server error", errorId }, 500);
      });
    },
  });
  activePort = server.port;
  return server;
}

if (process.env.MINI_SERVICE_NO_LISTEN !== "1") {
  const server = await startHealthMonitor();
  setTimeout(() => {
    runCheckRound().catch((err: unknown) => {
      structuredLog("error", "health.check_round_failed", {
        message: err instanceof Error ? err.message : String(err),
      });
    });
  }, 500);
  const timer = setInterval(() => {
    runCheckRound().catch((err: unknown) => {
      structuredLog("error", "health.check_round_failed", {
        message: err instanceof Error ? err.message : String(err),
      });
    });
  }, CHECK_INTERVAL_MS);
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
