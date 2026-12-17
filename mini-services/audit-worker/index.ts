/**
 * Alaminn.info — audit-worker (port 3003)
 *
 * Internal reporting & export service that compiles audit log summaries
 * from the main app's database via Prisma 7 driver adapters (`db-shim`).
 *
 * Security:
 *   - Binds to 127.0.0.1 by default (via `bun-shim`).
 *   - Rejects browser-originated requests and emits no CORS headers.
 *   - Requires `INTERNAL_SERVICE_SECRET` on `/report` and `/export` (and
 *     for detailed DB stats on `/health`).
 */

import { loadEnvConfig } from "../../src/lib/load-env";
loadEnvConfig();

import type { PrismaClient } from "@prisma/client";
import { resolveDatabaseUrl } from "../../src/lib/database-url";
import { csvCell } from "../../src/lib/csv";
import {
  Bun_,
  internalJsonResponse,
  isBrowserOriginatedRequest,
  requireInternalServiceAuth,
  verifyInternalServiceRequest,
  type ServerLike,
} from "../_shared/bun-shim";
import { closeAllPrismaClients, getPrisma } from "../_shared/db-shim";

const SERVICE_NAME = "audit-worker";
const DEFAULT_PORT = Number.parseInt(process.env.AUDIT_WORKER_PORT || "3003", 10) || 3003;

interface DbConfig {
  source: string;
  provider: "sqlite" | "mysql";
  rawUrl?: string;
}

function resolveDbConfig(): DbConfig {
  const fromAuditWorker = process.env.AUDIT_WORKER_DATABASE_URL?.trim();
  const fromMain = process.env.DATABASE_URL?.trim();
  const chosen = fromAuditWorker || fromMain;
  const resolved = resolveDatabaseUrl(chosen);
  return {
    source: fromAuditWorker ? "AUDIT_WORKER_DATABASE_URL" : fromMain ? "DATABASE_URL" : "dev-default",
    provider: /^mysqls?:\/\//i.test(resolved) ? "mysql" : "sqlite",
    rawUrl: resolved,
  };
}

const startedAt = Date.now();

function getDb(): { db: PrismaClient | null; config: DbConfig | null; error?: string } {
  try {
    const config = resolveDbConfig();
    return { db: getPrisma(config.rawUrl), config };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    structuredLog("error", "db.open_failed", { message });
    return { db: null, config: null, error: message };
  }
}

interface AuditRow {
  id: string;
  actorId: string | null;
  action: string;
  resource: string | null;
  resourceId: string | null;
  meta: string | null;
  ipHash: string | null;
  createdAt: Date | bigint | number | string;
}

function uptimeSeconds(): number {
  return Math.round((Date.now() - startedAt) / 1000);
}

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return internalJsonResponse(SERVICE_NAME, body, status, extraHeaders);
}

function csvResponse(csv: string, filename: string): Response {
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "X-Service": SERVICE_NAME,
    },
  });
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

function parseDateParam(value: string | null, defaultAt: number): number {
  if (!value) return defaultAt;
  const t = Date.parse(value);
  if (Number.isNaN(t)) return defaultAt;
  return t;
}

function safeJsonParse(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function toIso(d: Date | bigint | number | string | null | undefined): string | null {
  if (d === null || d === undefined) return null;
  let ms: number;
  if (d instanceof Date) {
    ms = d.getTime();
  } else if (typeof d === "bigint") {
    ms = Number(d);
  } else if (typeof d === "number") {
    ms = d;
  } else {
    const parsed = Date.parse(d);
    ms = Number.isNaN(parsed) ? Number(d) : parsed;
  }
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

async function fetchTotals(db: PrismaClient, fromDate: Date, toDate: Date) {
  const rows = await db.auditLog.aggregate({
    where: { createdAt: { gte: fromDate, lte: toDate } },
    _count: { _all: true },
    _min: { createdAt: true },
    _max: { createdAt: true },
  });
  return {
    total: rows._count._all,
    oldest: rows._min.createdAt,
    newest: rows._max.createdAt,
  };
}

async function fetchCountsByAction(db: PrismaClient, fromDate: Date, toDate: Date) {
  const rows = await db.auditLog.groupBy({
    by: ["action"],
    where: { createdAt: { gte: fromDate, lte: toDate } },
    _count: { _all: true },
    orderBy: { _count: { action: "desc" } },
  });
  return rows.map((r) => ({ key: r.action, count: r._count._all }));
}

async function fetchCountsByResource(db: PrismaClient, fromDate: Date, toDate: Date) {
  const rows = await db.auditLog.groupBy({
    by: ["resource"],
    where: { createdAt: { gte: fromDate, lte: toDate } },
    _count: { _all: true },
    orderBy: { _count: { resource: "desc" } },
    take: 50,
  });
  return rows.map((r) => ({ key: r.resource ?? "(none)", count: r._count._all }));
}

async function fetchTopActors(db: PrismaClient, fromDate: Date, toDate: Date) {
  const rows = await db.auditLog.groupBy({
    by: ["actorId"],
    where: { createdAt: { gte: fromDate, lte: toDate } },
    _count: { _all: true },
    orderBy: { _count: { actorId: "desc" } },
    take: 20,
  });
  return rows.map((r) => ({ key: r.actorId ?? "(anonymous)", count: r._count._all }));
}

async function fetchCountsByIp(db: PrismaClient, fromDate: Date, toDate: Date) {
  const rows = await db.auditLog.groupBy({
    by: ["ipHash"],
    where: { createdAt: { gte: fromDate, lte: toDate } },
    _count: { _all: true },
    orderBy: { _count: { ipHash: "desc" } },
    take: 20,
  });
  return rows.map((r) => ({ key: r.ipHash ?? "(none)", count: r._count._all }));
}

async function handleReport(url: URL): Promise<Response> {
  const { db, config } = getDb();
  if (!db || !config) {
    return json({ success: false, error: "Database unavailable" }, 503);
  }
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const fromMs = parseDateParam(url.searchParams.get("from"), now - 30 * dayMs);
  const toMs = parseDateParam(url.searchParams.get("to"), now);
  if (fromMs > toMs) {
    return json({ success: false, error: "'from' must be <= 'to'" }, 422);
  }
  const fromDate = new Date(fromMs);
  const toDate = new Date(toMs);
  try {
    const [totals, byAction, byResource, topActors, byIp] = await Promise.all([
      fetchTotals(db, fromDate, toDate),
      fetchCountsByAction(db, fromDate, toDate),
      fetchCountsByResource(db, fromDate, toDate),
      fetchTopActors(db, fromDate, toDate),
      fetchCountsByIp(db, fromDate, toDate),
    ]);
    return json({
      success: true,
      data: {
        range: { fromIso: fromDate.toISOString(), toIso: toDate.toISOString() },
        totals: {
          total: totals.total,
          uniqueActors: topActors.length,
          uniqueActions: byAction.length,
          oldestEvent: toIso(totals.oldest),
          newestEvent: toIso(totals.newest),
        },
        countsByAction: byAction,
        countsByResource: byResource,
        topActors,
        countsByIpHash: byIp,
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    structuredLog("error", "report.query_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return json({ success: false, error: "Query failed" }, 500);
  }
}

async function handleExport(url: URL): Promise<Response> {
  const { db } = getDb();
  if (!db) {
    return json({ success: false, error: "Database unavailable" }, 503);
  }
  const formatParam = (url.searchParams.get("format") || "json").toLowerCase();
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const fromMs = parseDateParam(url.searchParams.get("from"), now - 90 * dayMs);
  const toMs = parseDateParam(url.searchParams.get("to"), now);
  if (fromMs > toMs) {
    return json({ success: false, error: "'from' must be <= 'to'" }, 422);
  }
  const limitParam = url.searchParams.get("limit");
  const limit = limitParam ? Math.min(Math.max(parseInt(limitParam, 10) || 1000, 1), 10_000) : 5_000;

  let rows: AuditRow[];
  try {
    rows = await db.auditLog.findMany({
      where: { createdAt: { gte: new Date(fromMs), lte: new Date(toMs) } },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: {
        id: true,
        actorId: true,
        action: true,
        resource: true,
        resourceId: true,
        meta: true,
        ipHash: true,
        createdAt: true,
      },
    });
  } catch (err) {
    structuredLog("error", "export.query_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return json({ success: false, error: "Query failed" }, 500);
  }

  if (formatParam === "csv") {
    const header = ["id", "createdAt", "actorId", "action", "resource", "resourceId", "ipHash", "meta"];
    const lines = [header.join(",")];
    for (const r of rows) {
      lines.push(
        [
          csvCell(r.id),
          csvCell(toIso(r.createdAt)),
          csvCell(r.actorId),
          csvCell(r.action),
          csvCell(r.resource),
          csvCell(r.resourceId),
          csvCell(r.ipHash),
          csvCell(r.meta),
        ].join(","),
      );
    }
    const filename = `audit-log-${new Date(fromMs).toISOString().slice(0, 10)}_to_${new Date(toMs).toISOString().slice(0, 10)}.csv`;
    return csvResponse(lines.join("\n"), filename);
  }

  return json({
    success: true,
    data: {
      range: { fromIso: new Date(fromMs).toISOString(), toIso: new Date(toMs).toISOString() },
      count: rows.length,
      limit,
      rows: rows.map((r) => ({
        id: r.id,
        createdAt: toIso(r.createdAt),
        actorId: r.actorId,
        action: r.action,
        resource: r.resource,
        resourceId: r.resourceId,
        ipHash: r.ipHash,
        meta: safeJsonParse(r.meta),
      })),
    },
    generatedAt: new Date().toISOString(),
  });
}

async function handleHealth(req: Request): Promise<Response> {
  if (isBrowserOriginatedRequest(req)) {
    return json({ success: false, error: "Browser-originated requests to internal services are forbidden." }, 403);
  }
  const { db, config } = getDb();
  if (!db || !config) {
    return json(
      {
        status: "degraded",
        service: SERVICE_NAME,
        uptime: uptimeSeconds(),
        dbAvailable: false,
        timestamp: new Date().toISOString(),
      },
      503,
    );
  }
  try {
    const count = await db.auditLog.count();
    const isAuthed = verifyInternalServiceRequest(req).ok;
    return json({
      status: "ok",
      service: SERVICE_NAME,
      uptime: uptimeSeconds(),
      dbAvailable: true,
      ...(isAuthed
        ? {
            totalEvents: count,
            source: config.source,
            provider: config.provider,
          }
        : {}),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    structuredLog("error", "health.query_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return json(
      {
        status: "degraded",
        service: SERVICE_NAME,
        uptime: uptimeSeconds(),
        dbAvailable: false,
        timestamp: new Date().toISOString(),
      },
      503,
    );
  }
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

  if (pathname === "/report" && method === "GET") return handleReport(url);
  if (pathname === "/export" && method === "GET") return handleExport(url);

  return json({ success: false, error: "Not found", path: pathname, method }, 404);
}

export async function startAuditWorker(port = DEFAULT_PORT, hostname?: string): Promise<ServerLike> {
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
  const server = await startAuditWorker();
  console.log(`[${SERVICE_NAME}] listening on ${server.hostname}:${server.port}`);

  const shutdown = (signal: string) => {
    structuredLog("info", "service.stopping", { signal });
    void closeAllPrismaClients().finally(() => {
      server.stop(true);
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
