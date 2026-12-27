import { NextResponse, type NextRequest } from "next/server";
import { verifyCronAuth } from "@/lib/cron-auth";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/health-monitor
 *
 * Pings `/api/health` on the main Next.js app plus any sibling mini-service
 * whose base URL is configured, and aggregates the results into a single
 * pass/fail status. Each ping has a 2-second timeout to keep the whole cron
 * run under ~10 seconds even when a service is unreachable.
 *
 * No deploy artefact starts the sibling mini-services (see
 * `docs/MINI-SERVICES.md`), so their probes are opt-in: a sibling without
 * `MINI_SERVICE_*_URL` is reported as `not_configured` and is left out of the
 * up/total count. Probing an unconfigured service on a hard-coded port would
 * report `degraded` on every run and train operators to ignore the signal.
 *
 * Schedule: every 5 minutes (`deploy/cron/alaminn.crontab`).
 *
 * Auth: requires `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret`
 * header matching the `CRON_SECRET` environment variable. Returns 401 on
 * auth failure, 503 if the server is misconfigured (no CRON_SECRET).
 */

type ServiceKey =
  | "main"
  | "notification"
  | "emailWorker"
  | "auditWorker"
  | "healthMonitor";

interface PingResult {
  key: ServiceKey;
  label: string;
  url: string | null;
  status: "up" | "down" | "not_configured";
  httpStatus: number | null;
  error: string | null;
  durationMs: number | null;
}

const PING_TIMEOUT_MS = 2000;

/** Sibling mini-services, in the order they are reported. */
const SIBLING_SERVICES: ReadonlyArray<{ key: Exclude<ServiceKey, "main">; label: string; envVar: string }> = [
  { key: "notification", label: "notification-service", envVar: "MINI_SERVICE_NOTIFICATION_URL" },
  { key: "emailWorker", label: "email-worker", envVar: "MINI_SERVICE_EMAIL_WORKER_URL" },
  { key: "auditWorker", label: "audit-worker", envVar: "MINI_SERVICE_AUDIT_WORKER_URL" },
  { key: "healthMonitor", label: "health-monitor", envVar: "MINI_SERVICE_HEALTH_MONITOR_URL" },
];

/**
 * Resolve a sibling's `/health` URL from its environment variable. An empty
 * variable means "not deployed"; a value that is not an http(s) URL is a
 * misconfiguration and is reported as down rather than silently skipped.
 */
function resolveHealthUrl(envVar: string): { url: string } | { url: null; error: string | null } {
  const raw = process.env[envVar]?.trim();
  if (!raw) return { url: null, error: null };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { url: null, error: "invalid_url" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { url: null, error: "invalid_url" };
  }
  const base = raw.replace(/\/+$/, "");
  return { url: `${base}/health` };
}

function unprobed(key: ServiceKey, label: string, status: "not_configured" | "down", error: string | null = null): PingResult {
  return { key, label, url: null, status, httpStatus: null, error, durationMs: null };
}

async function ping(url: string, label: string, key: ServiceKey): Promise<PingResult> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {};
    const internalSecret = process.env.INTERNAL_SERVICE_SECRET?.trim();
    if (key !== "main" && internalSecret) {
      headers["x-internal-service-secret"] = internalSecret;
    }
    const res = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers,
    });
    clearTimeout(timer);
    return {
      key,
      label,
      url,
      status: res.ok ? "up" : "down",
      httpStatus: res.status,
      error: null,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    clearTimeout(timer);
    const message =
      err instanceof Error
        ? err.name === "AbortError"
          ? "timeout"
          : err.message
        : serverErrorId(err, "cron/health-monitor");
    return {
      key,
      label,
      url,
      status: "down",
      httpStatus: null,
      error: message,
      durationMs: Date.now() - start,
    };
  }
}

export async function GET(request: NextRequest) {
  const auth = verifyCronAuth(request);
  if (!auth.ok) {
    return NextResponse.json(
      {
        success: false,
        message: "Unauthorized",
        data: null,
        meta: {},
        errors: [auth.error],
      },
      { status: auth.status }
    );
  }

  try {
    const now = new Date();
    // Probe the configured public site, else this process over loopback. The
    // request origin follows the Host header, so it must not pick the target.
    const origin =
      process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "") ||
      `http://127.0.0.1:${Number(process.env.PORT) || 3000}`;

    const siblingTargets = SIBLING_SERVICES.map((service) => {
      const resolved = resolveHealthUrl(service.envVar);
      if (resolved.url !== null) {
        return { kind: "ping" as const, target: { url: resolved.url, label: service.label, key: service.key } };
      }
      return resolved.error === null
        ? { kind: "unprobed" as const, result: unprobed(service.key, service.label, "not_configured") }
        : { kind: "unprobed" as const, result: unprobed(service.key, service.label, "down", resolved.error) };
    });

    const results = await Promise.all([
      ping(`${origin}/api/health`, "Next.js main app (/api/health)", "main"),
      ...siblingTargets.map((entry) => (entry.kind === "ping" ? ping(entry.target.url, entry.target.label, entry.target.key) : entry.result)),
    ]);

    const down = results.filter((r) => r.status === "down");
    const up = results.filter((r) => r.status === "up").length;
    const total = up + down.length;
    const skipped = results.length - total;

    console.log(
      `[cron:health-monitor] ${up}/${total} services up${skipped > 0 ? ` (${skipped} not configured)` : ""}${
        down.length === 0 ? "" : " — down: " + down.map((r) => r.key).join(",")
      }`
    );

    return NextResponse.json({
      success: true,
      message: "Health monitor scan complete.",
      data: {
        overall: down.length === 0 ? "healthy" : "degraded",
        up,
        total,
        skipped,
        services: results,
      },
      meta: {
        scannedAt: now.toISOString(),
        perPingTimeoutMs: PING_TIMEOUT_MS,
      },
      errors: [],
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: "Cron job failed",
        data: null,
        meta: {},
        errors: [serverErrorId(error, "cron/health-monitor")],
      },
      { status: 500 }
    );
  }
}
