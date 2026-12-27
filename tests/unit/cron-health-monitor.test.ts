import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as healthMonitorGet } from "@/app/api/cron/health-monitor/route";

const CRON_SECRET = "cron-health-monitor-test-secret-32b";
const SIBLING_ENV_VARS = [
  "MINI_SERVICE_NOTIFICATION_URL",
  "MINI_SERVICE_EMAIL_WORKER_URL",
  "MINI_SERVICE_AUDIT_WORKER_URL",
  "MINI_SERVICE_HEALTH_MONITOR_URL",
] as const;

type PingBody = {
  success: boolean;
  data: {
    overall: "healthy" | "degraded";
    up: number;
    total: number;
    skipped: number;
    services: Array<{
      key: string;
      label: string;
      url: string | null;
      status: "up" | "down" | "not_configured";
      httpStatus: number | null;
      error: string | null;
    }>;
  };
};

describe("GET /api/cron/health-monitor", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.CRON_SECRET = CRON_SECRET;
    process.env.NEXT_PUBLIC_SITE_URL = "https://alaminn.example";
    for (const name of SIBLING_ENV_VARS) delete process.env[name];
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  function authorizedRequest() {
    return new NextRequest("https://alaminn.example/api/cron/health-monitor", {
      headers: { "x-cron-secret": CRON_SECRET },
    });
  }

  function okResponse(status = 200): Response {
    return new Response(null, { status });
  }

  it("documents every sibling probe variable in .env.example", () => {
    const route = readFileSync("src/app/api/cron/health-monitor/route.ts", "utf8");
    const envExample = readFileSync(".env.example", "utf8");
    const declared = [...route.matchAll(/envVar: "([A-Z_0-9]+)"/g)].map((match) => match[1]);
    expect(declared).toEqual([...SIBLING_ENV_VARS]);
    for (const name of declared) {
      expect(envExample, name).toMatch(new RegExp(`^${name}=""`, "m"));
    }
  });

  it("rejects unauthorized requests with 401 and fails closed with 503 when CRON_SECRET is unset", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => okResponse());
    vi.stubGlobal("fetch", fetchMock);

    const unauthorized = await healthMonitorGet(new NextRequest("https://alaminn.example/api/cron/health-monitor"));
    expect(unauthorized.status).toBe(401);

    delete process.env.CRON_SECRET;
    const unconfigured = await healthMonitorGet(authorizedRequest());
    expect(unconfigured.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks only the main app when no sibling mini-service is configured", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => okResponse());
    vi.stubGlobal("fetch", fetchMock);

    const response = await healthMonitorGet(authorizedRequest());
    expect(response.status).toBe(200);
    const body = (await response.json()) as PingBody;
    expect(body.data).toMatchObject({ overall: "healthy", up: 1, total: 1, skipped: 4 });
    expect(body.data.services).toEqual([
      expect.objectContaining({ key: "main", url: "https://alaminn.example/api/health", status: "up", httpStatus: 200 }),
      { key: "notification", label: "notification-service", url: null, status: "not_configured", httpStatus: null, error: null, durationMs: null },
      { key: "emailWorker", label: "email-worker", url: null, status: "not_configured", httpStatus: null, error: null, durationMs: null },
      { key: "auditWorker", label: "audit-worker", url: null, status: "not_configured", httpStatus: null, error: null, durationMs: null },
      { key: "healthMonitor", label: "health-monitor", url: null, status: "not_configured", httpStatus: null, error: null, durationMs: null },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://alaminn.example/api/health");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ headers: {}, cache: "no-store" });
  });

  it("never takes the probe target from the request's host", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => okResponse());
    vi.stubGlobal("fetch", fetchMock);
    await healthMonitorGet(
      new NextRequest("https://attacker.example/api/cron/health-monitor", {
        headers: { "x-cron-secret": CRON_SECRET },
      })
    );
    expect(fetchMock.mock.calls[0][0]).toBe("https://alaminn.example/api/health");
  });

  it("probes a configured sibling, sends it the internal secret, and reports it down when it fails", async () => {
    process.env.INTERNAL_SERVICE_SECRET = "internal-service-secret";
    process.env.MINI_SERVICE_EMAIL_WORKER_URL = "http://127.0.0.1:3002/";
    process.env.MINI_SERVICE_AUDIT_WORKER_URL = "http://127.0.0.1:3003";
    const fetchMock = vi.fn(async (url: string, _init: RequestInit) => {
      if (url === "http://127.0.0.1:3002/health") return okResponse();
      if (url === "http://127.0.0.1:3003/health") return okResponse(503);
      return okResponse();
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await healthMonitorGet(authorizedRequest());
    const body = (await response.json()) as PingBody;
    expect(body.data).toMatchObject({ overall: "degraded", up: 2, total: 3, skipped: 2 });
    expect(body.data.services.find((service) => service.key === "emailWorker")).toMatchObject({
      url: "http://127.0.0.1:3002/health",
      status: "up",
      httpStatus: 200,
    });
    expect(body.data.services.find((service) => service.key === "auditWorker")).toMatchObject({
      url: "http://127.0.0.1:3003/health",
      status: "down",
      httpStatus: 503,
    });

    const headersByUrl = new Map(fetchMock.mock.calls.map(([url, init]) => [url, init.headers as Record<string, string>]));
    expect(headersByUrl.get("https://alaminn.example/api/health")).toEqual({});
    expect(headersByUrl.get("http://127.0.0.1:3002/health")).toEqual({ "x-internal-service-secret": "internal-service-secret" });
    expect(headersByUrl.get("http://127.0.0.1:3003/health")).toEqual({ "x-internal-service-secret": "internal-service-secret" });
  });

  it("reports a malformed sibling URL as down instead of skipping it", async () => {
    process.env.MINI_SERVICE_NOTIFICATION_URL = "localhost:3005";
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => okResponse());
    vi.stubGlobal("fetch", fetchMock);

    const response = await healthMonitorGet(authorizedRequest());
    const body = (await response.json()) as PingBody;
    expect(body.data).toMatchObject({ overall: "degraded", up: 1, total: 2, skipped: 3 });
    expect(body.data.services.find((service) => service.key === "notification")).toMatchObject({
      url: null,
      status: "down",
      error: "invalid_url",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives a hanging sibling a two-second timeout and reports the main app as healthy", async () => {
    vi.useFakeTimers();
    process.env.MINI_SERVICE_HEALTH_MONITOR_URL = "http://127.0.0.1:3004";
    const fetchMock = vi.fn((url: string, init: RequestInit) => {
      if (url === "https://alaminn.example/api/health") return Promise.resolve(okResponse());
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const pending = healthMonitorGet(authorizedRequest());
    await vi.advanceTimersByTimeAsync(2000);
    const response = await pending;
    const body = (await response.json()) as PingBody;
    expect(body.data).toMatchObject({ overall: "degraded", up: 1, total: 2, skipped: 3 });
    expect(body.data.services.find((service) => service.key === "healthMonitor")).toMatchObject({
      url: "http://127.0.0.1:3004/health",
      status: "down",
      error: "timeout",
    });
    expect(body.data.services.find((service) => service.key === "main")).toMatchObject({ status: "up" });
  });
});
