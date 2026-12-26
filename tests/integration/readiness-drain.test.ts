import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(async () => ({ id: "row" })),
  isShuttingDown: vi.fn(() => false),
}));

vi.mock("@/lib/db", () => ({
  db: {
    inquiry: { findFirst: mocks.findFirst },
    staffSession: { findFirst: mocks.findFirst },
    uciRequirementRecord: { findFirst: mocks.findFirst },
    message: { findFirst: mocks.findFirst },
  },
}));

vi.mock("@/lib/shutdown", () => ({ isShuttingDown: mocks.isShuttingDown }));

import { GET } from "@/app/api/health/ready/route";

const request = () => new Request("https://alaminn.info/api/health/ready");

beforeEach(() => {
  mocks.findFirst.mockClear();
  mocks.isShuttingDown.mockReset();
  mocks.isShuttingDown.mockReturnValue(false);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/health/ready", () => {
  it("reports ready when the database answers", async () => {
    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ready: true });
    expect(mocks.findFirst).toHaveBeenCalledTimes(4);
  });

  it("reports 503 without querying the database once shutdown has begun", async () => {
    mocks.isShuttingDown.mockReturnValue(true);

    const response = await GET(request());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ready: false, reason: "shutting_down" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  // The E2E harness boots the production standalone bundle (NODE_ENV is
  // forced to "production" by its server.js), so the disposable-instance
  // challenge must verify there too — guarded by the per-run secret and
  // the disposable DATABASE_URL path, not by NODE_ENV.
  it("verifies the disposable instance challenge in production mode", async () => {
    const key = "k".repeat(64);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALAMINN_TEST_INSTANCE", key);
    vi.stubEnv("DATABASE_URL", "file:/tmp/alaminn-test-ab12cd/test.sqlite");

    const response = await GET(
      new Request("https://alaminn.info/api/health/ready", {
        headers: { "x-alaminn-test-instance": key },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("x-alaminn-test-instance")).toBe("verified");
  });

  it("does not verify the instance challenge for a wrong key or a non-disposable database", async () => {
    const key = "k".repeat(64);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALAMINN_TEST_INSTANCE", key);

    // Right database shape, wrong key.
    vi.stubEnv("DATABASE_URL", "file:/tmp/alaminn-test-ab12cd/test.sqlite");
    const wrongKey = await GET(
      new Request("https://alaminn.info/api/health/ready", {
        headers: { "x-alaminn-test-instance": "w".repeat(64) },
      }),
    );
    expect(wrongKey.headers.get("x-alaminn-test-instance")).toBeNull();

    // Right key, production-shaped database URL.
    vi.stubEnv("DATABASE_URL", "file:/srv/alaminn/production.sqlite");
    const rightKeyWrongDb = await GET(
      new Request("https://alaminn.info/api/health/ready", {
        headers: { "x-alaminn-test-instance": key },
      }),
    );
    expect(rightKeyWrongDb.headers.get("x-alaminn-test-instance")).toBeNull();
  });

  it("reports 503 when the database is unreachable", async () => {
    mocks.findFirst.mockRejectedValueOnce(new Error("database is locked"));

    const response = await GET(request());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ready: false });
  });
});
