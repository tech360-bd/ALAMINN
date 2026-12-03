import { beforeEach, describe, expect, it, vi } from "vitest";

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

  it("reports 503 when the database is unreachable", async () => {
    mocks.findFirst.mockRejectedValueOnce(new Error("database is locked"));

    const response = await GET(request());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ready: false });
  });
});
