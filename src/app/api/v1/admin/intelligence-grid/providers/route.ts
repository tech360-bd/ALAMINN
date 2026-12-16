import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { writeGridAudit } from "@/lib/grid/audit";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { describeProviders } from "@/lib/grid/provider-registry";
import { testFreeProviderConnection } from "@/lib/ai/free-router";
import { FREE_PROVIDER_MAP, type FreeProviderId } from "@/lib/ai/free-providers";

/**
 * GET  /api/v1/admin/intelligence-grid/providers  — configuration + latest health
 * POST /api/v1/admin/intelligence-grid/providers  — run a real connection test
 *
 * The POST is the only thing in the Grid that produces provider health, and it
 * produces it by making a real request. There is no seeding of `reachable` and no
 * default of "healthy": a provider with no check row is NOT_TESTED, which the
 * console renders in amber rather than green.
 *
 * When the provider has no credential, the test short-circuits and records
 * `unconfigured` — a real observation ("there is nothing to call") rather than a
 * call that would fail at the network layer with a less useful message.
 */

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requirePermission(req, "intelligence_grid.view");
  if (auth.denied) return auth.response;

  const checks = await db.gridProviderHealth.findMany({
    orderBy: { checkedAt: "desc" },
    take: 300,
  });

  const latest = new Map<string, { status: string; checkedAt: Date; latencyMs: number | null; detail: string | null }>();
  const history = new Map<string, typeof checks>();
  for (const check of checks) {
    if (!latest.has(check.providerId)) {
      latest.set(check.providerId, {
        status: check.status,
        checkedAt: check.checkedAt,
        latencyMs: check.latencyMs,
        detail: check.detail,
      });
    }
    const list = history.get(check.providerId) ?? [];
    if (list.length < 8) list.push(check);
    history.set(check.providerId, list);
  }

  const providers = await describeProviders(latest);

  return NextResponse.json({
    success: true,
    message: "OK",
    data: {
      items: providers.map((p) => ({
        ...p,
        // The credential value itself never leaves the server; `keyHint` is masked.
        history: (history.get(p.id) ?? []).map((h) => ({
          status: h.status,
          checkedAt: h.checkedAt,
          latencyMs: h.latencyMs,
          httpStatus: h.httpStatus,
        })),
      })),
      summary: {
        total: providers.length,
        configured: providers.filter((p) => p.configured).length,
        reachable: providers.filter((p) => p.health === "reachable").length,
        notTested: providers.filter((p) => p.health === "NOT_TESTED").length,
        unconfigured: providers.filter((p) => p.health === "UNCONFIGURED").length,
      },
    },
    meta: { privileged: true },
    errors: [],
  });
}

export async function POST(req: NextRequest) {
  // A connection test spends provider quota and is a security-relevant action,
  // so it needs `operate` rather than `view`.
  const auth = await requirePermission(req, "intelligence_grid.operate");
  if (auth.denied) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid JSON body.", data: null, meta: {}, errors: ["invalid_json"] },
      { status: 400 },
    );
  }

  const providerId = String(body.providerId ?? "").trim();
  if (!(providerId in FREE_PROVIDER_MAP)) {
    return NextResponse.json(
      { success: false, message: "Unknown provider.", data: null, meta: {}, errors: ["provider_unknown"] },
      { status: 422 },
    );
  }

  const providers = await describeProviders();
  const config = providers.find((p) => p.id === providerId);

  // Not configured: record the observation and stop. Calling out with no key
  // would produce a 401 we already know the meaning of.
  if (!config || !config.configured) {
    const row = await db.gridProviderHealth.create({
      data: {
        providerId,
        status: "unconfigured",
        detail: "No credential is present for this adapter. Nothing was called.",
      },
    });
    return NextResponse.json({
      success: true,
      message: "Recorded as unconfigured. No request was made, because there is no credential to send.",
      data: { providerId, status: "unconfigured", checkedAt: row.checkedAt },
      meta: {},
      errors: [],
    });
  }

  // Real call. This is the only place provider health is earned.
  const started = Date.now();
  let status: "reachable" | "unauthenticated" | "rate_limited" | "error" | "timeout" = "error";
  const httpStatus: number | null = null;
  let errorCode: string | null = null;
  let detail = "";

  try {
    const result = await testFreeProviderConnection(providerId as FreeProviderId, undefined, AbortSignal.timeout(30_000));
    const latency = Date.now() - started;

    if (result.ok) {
      status = "reachable";
      detail = `Reached ${result.modelUsed || "a model"} in ${latency} ms.`;
    } else {
      const message = (result.error ?? "unknown").slice(0, 400);
      if (/401|403|unauthor|invalid.?key|forbidden/i.test(message)) {
        status = "unauthenticated";
        errorCode = "auth_failed";
      } else if (/429|rate.?limit|quota/i.test(message)) {
        status = "rate_limited";
        errorCode = "rate_limited";
      } else if (/timeout|abort/i.test(message)) {
        status = "timeout";
        errorCode = "timeout";
      } else {
        status = "error";
        errorCode = "provider_error";
      }
      detail = message;
    }

    const row = await db.gridProviderHealth.create({
      data: {
        providerId,
        status,
        httpStatus,
        latencyMs: Date.now() - started,
        errorCode,
        detail: detail.slice(0, 2000),
      },
    });

    await writeGridAudit({
      action: "grid.provider.tested",
      resource: "grid_provider",
      resourceId: providerId,
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      meta: { status, latencyMs: row?.latencyMs ?? null },
    });

    logger.info("grid.provider.tested", { providerId, status, by: auth.session.email });

    return NextResponse.json({
      success: true,
      // `success` means the check ran, not that the provider is healthy.
      message: `Check completed: ${status}.`,
      data: { providerId, status, latencyMs: row.latencyMs, detail: row.detail },
      meta: {},
      errors: [],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    const isTimeout = /timeout|abort/i.test(message);

    let row = null;
    try {
      row = await db.gridProviderHealth.create({
        data: {
          providerId,
          status: isTimeout ? "timeout" : "error",
          latencyMs: Date.now() - started,
          errorCode: isTimeout ? "timeout" : "check_failed",
          detail: message.slice(0, 2000),
        },
      });
    } catch (error) {
      logger.error("grid.provider.health_persist_failed", {
        providerId,
        error: error instanceof Error ? error.message : "unknown",
      });
    }

    return NextResponse.json({
      success: true,
      message: `Check completed: ${isTimeout ? "timeout" : "error"}.`,
      data: { providerId, status: row?.status ?? "error", detail: message.slice(0, 400) },
      meta: {},
      errors: [],
    });
  }
}
