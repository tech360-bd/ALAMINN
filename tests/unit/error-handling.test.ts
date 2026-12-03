/**
 * Error handling regressions.
 *
 *   - serverErrorId() logs the real failure and returns only a correlation id.
 *   - The ecosystem list endpoints accept page / pageSize as query strings
 *     (they used to reject every value with 400).
 *   - A duplicate-lead 409 does not disclose the stored email address.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { serverErrorId } from "@/lib/http/safe-error";

const credential = { id: "cred-1", name: "bridge" };

vi.mock("@/lib/ecosystem/gateway", () => ({
  verifyEcosystemRequest: vi.fn(async () => ({ allowed: true, credential })),
  logEcosystemUsage: vi.fn(async () => undefined),
}));
vi.mock("@/lib/crm/lead-hygiene", () => ({
  findDuplicateContacts: vi.fn(),
  recomputeContactScore: vi.fn(async () => undefined),
}));
vi.mock("@/lib/automation/engine", () => ({
  fireAutomationEvent: vi.fn(async () => undefined),
  contactEventFields: vi.fn(() => ({})),
}));
vi.mock("@/lib/api-platform/webhooks", () => ({ emitWebhookEvent: vi.fn(async () => undefined) }));

const dbMock = {
  contact: { findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
  higherStudyReferral: { findMany: vi.fn(), count: vi.fn(), create: vi.fn() },
  note: { create: vi.fn() },
};
vi.mock("@/lib/db", () => ({ db: dbMock }));

beforeEach(async () => {
  vi.clearAllMocks();
  const { findDuplicateContacts } = await import("@/lib/crm/lead-hygiene");
  vi.mocked(findDuplicateContacts).mockResolvedValue([]);
  dbMock.contact.findMany.mockResolvedValue([]);
  dbMock.contact.count.mockResolvedValue(0);
  dbMock.higherStudyReferral.findMany.mockResolvedValue([]);
  dbMock.higherStudyReferral.count.mockResolvedValue(0);
});
afterEach(() => vi.restoreAllMocks());

describe("serverErrorId", () => {
  it("returns an id and keeps the exception text out of it", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const id = serverErrorId(new Error("Invalid `prisma.contact.create()` invocation: table Contact"), "test");
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(id).not.toContain("prisma");
    expect(spy).toHaveBeenCalledTimes(1);
    const logged = spy.mock.calls[0].join(" ");
    expect(logged).toContain("prisma.contact.create");
    expect(logged).toContain(id);
  });

  it("handles non-Error values", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(serverErrorId("plain string failure", "test")).toMatch(/^[0-9a-f-]{36}$/);
    expect(spy.mock.calls[0].join(" ")).toContain("plain string failure");
  });

  it("returns a distinct id per failure", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(serverErrorId(new Error("a"), "t")).not.toBe(serverErrorId(new Error("a"), "t"));
  });
});

describe("GET /api/v1/ecosystem/leads pagination", () => {
  const get = async (query: string): Promise<Response> => {
    const { GET } = await import("@/app/api/v1/ecosystem/leads/route");
    const res = await GET(new NextRequest(`https://alaminn.info/api/v1/ecosystem/leads${query}`));
    if (!res) throw new Error("route returned no response");
    return res;
  };

  it("accepts page and pageSize as query strings", async () => {
    const res = await get("?page=2&pageSize=10");
    expect(res.status).toBe(200);
    expect((await res.json()).meta).toEqual({ page: 2, pageSize: 10, total: 0 });
    expect(dbMock.contact.findMany.mock.calls[0][0]).toMatchObject({ skip: 10, take: 10 });
  });

  it("defaults to page 1 / pageSize 20", async () => {
    const res = await get("");
    expect(res.status).toBe(200);
    expect((await res.json()).meta).toEqual({ page: 1, pageSize: 20, total: 0 });
  });

  it("still rejects out-of-range and non-numeric values with 400", async () => {
    for (const query of ["?page=0", "?page=1001", "?pageSize=51", "?page=abc", "?page=1.5", "?page="]) {
      const res = await get(query);
      expect(res.status, query).toBe(400);
      expect((await res.json()).error).toBe("invalid_query");
    }
    expect(dbMock.contact.findMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/v1/ecosystem/applications pagination", () => {
  const get = async (query: string): Promise<Response> => {
    const { GET } = await import("@/app/api/v1/ecosystem/applications/route");
    const res = await GET(new NextRequest(`https://alaminn.info/api/v1/ecosystem/applications${query}`));
    if (!res) throw new Error("route returned no response");
    return res;
  };

  it("accepts page and pageSize as query strings", async () => {
    const res = await get("?page=3&pageSize=5&status=created");
    expect(res.status).toBe(200);
    expect((await res.json()).meta).toEqual({ page: 3, pageSize: 5, total: 0 });
    expect(dbMock.higherStudyReferral.findMany.mock.calls[0][0]).toMatchObject({ skip: 10, take: 5 });
  });

  it("rejects an unknown status", async () => {
    expect((await get("?status=bogus")).status).toBe(400);
  });
});

describe("POST /api/v1/ecosystem/leads duplicate response", () => {
  const post = async (body: unknown): Promise<Response> => {
    const { POST } = await import("@/app/api/v1/ecosystem/leads/route");
    const res = await POST(
      new NextRequest("https://alaminn.info/api/v1/ecosystem/leads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    if (!res) throw new Error("route returned no response");
    return res;
  };

  it("does not disclose the stored email of a phone match", async () => {
    const { findDuplicateContacts } = await import("@/lib/crm/lead-hygiene");
    vi.mocked(findDuplicateContacts).mockResolvedValueOnce([
      { id: "c1", email: "private-person@example.com", matchOn: ["phone"] },
    ] as never);
    const res = await post({ fullName: "Caller", email: "caller@example.com", phone: "+8801700000000" });
    expect(res.status).toBe(409);
    const text = await res.text();
    expect(text).not.toContain("private-person@example.com");
    const body = JSON.parse(text);
    expect(body.meta.matches).toEqual([{ id: "c1", matchOn: ["phone"] }]);
    expect(dbMock.contact.create).not.toHaveBeenCalled();
  });

  it("does not leak the database error when the write fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    dbMock.contact.create.mockRejectedValueOnce(new Error("Invalid `prisma.contact.create()` invocation: UNIQUE constraint failed: Contact.email"));
    const res = await post({ fullName: "Caller", email: "caller@example.com" });
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("prisma");
    expect(text).not.toContain("UNIQUE");
    expect(JSON.parse(text).message).toBe("Lead write failed.");
    expect(JSON.parse(text).meta.errorId).toMatch(/^[0-9a-f-]{36}$/);
    expect(spy.mock.calls[0].join(" ")).toContain("UNIQUE constraint failed");
  });
});
