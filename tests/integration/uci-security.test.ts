/**
 * UCI API security and cost controls.
 *
 *   - /api/uci/jobs is an operator view: no session → 401, wrong role → 403.
 *   - /api/uci/stats computes once per TTL window and shares one pass between
 *     concurrent callers (it used to re-read every requirement record per
 *     request from a public page).
 *   - /api/uci/institutions pushes the english-test / scholarship filter down
 *     to SQL as a broad pre-filter and caches the country list.
 *   - /api/uci/institutions/name is bounded.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const sessionState: { user: { role: string; email: string; name: string; accountId: string; sessionId: string } | null } = { user: null };

vi.mock("@/lib/auth/session", () => ({
  getSessionUser: vi.fn(async () => sessionState.user),
}));

const dbMock = {
  uciCollectionJob: { findMany: vi.fn() },
  uciInstitution: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
  uciRequirementRecord: { findMany: vi.fn() },
  uciProgramme: { findMany: vi.fn() },
  uciSource: { findMany: vi.fn() },
  uciVerificationEvent: { findMany: vi.fn() },
};

vi.mock("@/lib/db", () => ({ db: dbMock }));

const STAFF = { role: "EDITOR", email: "editor@example.invalid", name: "Editor", accountId: "a1", sessionId: "s1" };

beforeEach(async () => {
  vi.clearAllMocks();
  sessionState.user = null;
  const { resetUciCaches } = await import("@/lib/uci/cache");
  resetUciCaches();
  dbMock.uciCollectionJob.findMany.mockResolvedValue([{ id: "j1", targetUrl: "https://example.edu/", lastError: null }]);
  dbMock.uciInstitution.findMany.mockImplementation(
    async (args: { select?: Record<string, unknown>; include?: unknown }) => {
      if (args?.include) {
        return [
          {
            id: "i1",
            canonicalName: "Example University",
            country: "Testland",
            institutionType: "UNIVERSITY",
            priorityCohort: false,
            officialWebsite: null,
            _count: { records: 1, programmes: 0 },
            records: [
              {
                id: "r1",
                fieldsJson: JSON.stringify({ ug_ielts: "6.0", scholarship: "Available" }),
                verificationStatus: "SOURCE_CHECK_REQUIRED",
                context: "UG",
              },
            ],
          },
        ];
      }
      if (args?.select?.id) return [{ id: "i1", canonicalName: "Example University" }];
      if (args?.select?.country && Object.keys(args.select).length === 1) return [{ country: "Testland" }];
      return [{ country: "Testland", priorityCohort: false, institutionType: "UNIVERSITY" }];
    },
  );
  dbMock.uciRequirementRecord.findMany.mockResolvedValue([
    { id: "r1", institutionId: "i1", fieldsJson: JSON.stringify({ ug_ielts: "6.0" }), sourceFile: "f", sheet: "s", rowNumber: 1, verificationStatus: "SOURCE_CHECK_REQUIRED", context: "UG" },
  ]);
  dbMock.uciProgramme.findMany.mockResolvedValue([]);
  dbMock.uciSource.findMany.mockResolvedValue([]);
  dbMock.uciVerificationEvent.findMany.mockResolvedValue([]);
  dbMock.uciInstitution.count.mockResolvedValue(1);
});

describe("GET /api/uci/jobs", () => {
  it("requires a session", async () => {
    const { GET } = await import("@/app/api/uci/jobs/route");
    const res = await GET();
    expect(res.status).toBe(401);
    expect(dbMock.uciCollectionJob.findMany).not.toHaveBeenCalled();
  });

  it("rejects a role without uci.edit", async () => {
    sessionState.user = { ...STAFF, role: "VIEWER" };
    const { GET } = await import("@/app/api/uci/jobs/route");
    expect((await GET()).status).toBe(403);
    sessionState.user = { ...STAFF, role: "AGENT" };
    expect((await GET()).status).toBe(403);
    expect(dbMock.uciCollectionJob.findMany).not.toHaveBeenCalled();
  });

  it("returns jobs to ADMIN and EDITOR and marks the response no-store", async () => {
    for (const role of ["ADMIN", "EDITOR"]) {
      sessionState.user = { ...STAFF, role };
      const { GET } = await import("@/app/api/uci/jobs/route");
      const res = await GET();
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect((await res.json()).jobs).toHaveLength(1);
    }
  });

  it("is listed in the proxy role gate", async () => {
    const { rolesForPath } = await import("@/lib/auth/rbac");
    expect(rolesForPath("/api/uci/jobs")).toEqual(["ADMIN", "EDITOR"]);
  });
});

describe("GET /api/uci/stats", () => {
  it("computes once and serves the cached payload", async () => {
    const { GET } = await import("@/app/api/uci/stats/route");
    const first = await GET();
    expect(first.status).toBe(200);
    expect(first.headers.get("Cache-Control")).toContain("s-maxage=60");
    const second = await GET();
    expect(await second.json()).toEqual(await first.json());
    expect(dbMock.uciRequirementRecord.findMany).toHaveBeenCalledTimes(1);
    expect(dbMock.uciInstitution.findMany).toHaveBeenCalledTimes(2);
  });

  it("shares a single computation between concurrent callers", async () => {
    const { GET } = await import("@/app/api/uci/stats/route");
    const responses = await Promise.all(Array.from({ length: 6 }, () => GET()));
    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect(dbMock.uciRequirementRecord.findMany).toHaveBeenCalledTimes(1);
  });

  it("recomputes after the cache is reset", async () => {
    const { GET } = await import("@/app/api/uci/stats/route");
    await GET();
    const { resetUciCaches } = await import("@/lib/uci/cache");
    resetUciCaches();
    await GET();
    expect(dbMock.uciRequirementRecord.findMany).toHaveBeenCalledTimes(2);
  });

  it("does not cache a failed computation", async () => {
    const { GET } = await import("@/app/api/uci/stats/route");
    dbMock.uciRequirementRecord.findMany.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(GET()).rejects.toThrow("database unavailable");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(dbMock.uciRequirementRecord.findMany).toHaveBeenCalledTimes(2);
  });
});

describe("GET /api/uci/institutions", () => {
  function call(query: string) {
    return import("@/app/api/uci/institutions/route").then(({ GET }) =>
      GET(new NextRequest(`http://localhost/api/uci/institutions?${query}`)),
    );
  }

  it("pushes the english-test filter down to SQL", async () => {
    const res = await call("englishTest=IELTS");
    expect(res.status).toBe(200);
    const batchCall = dbMock.uciInstitution.findMany.mock.calls.find(([args]) => args?.include)?.[0];
    expect(batchCall.where).toEqual({ records: { some: { AND: [{ fieldsJson: { contains: "ielts" } }] } } });
    // The exact filter still runs in JS on the hydrated rows.
    const body = await res.json();
    expect(body.total).toBe(1);
    expect(body.items[0].englishTests).toEqual(["IELTS"]);
  });

  it("combines both filters with AND", async () => {
    await call("englishTest=ielts&scholarship=1");
    const batchCall = dbMock.uciInstitution.findMany.mock.calls.find(([args]) => args?.include)?.[0];
    expect(batchCall.where.records.some.AND).toEqual([
      { fieldsJson: { contains: "ielts" } },
      { fieldsJson: { contains: "scholarship" } },
    ]);
  });

  it("does not add a record predicate for the plain directory", async () => {
    await call("country=Testland&page=2");
    const pagedCall = dbMock.uciInstitution.findMany.mock.calls.find(([args]) => args?.skip === 12)?.[0];
    expect(pagedCall.where).toEqual({ country: "Testland" });
    expect(dbMock.uciInstitution.count).toHaveBeenCalledTimes(1);
  });

  it("caches the country list", async () => {
    await call("q=a");
    await call("q=b");
    const countryQueries = dbMock.uciInstitution.findMany.mock.calls.filter(
      ([args]) => args?.select?.country && Object.keys(args.select).length === 1,
    );
    expect(countryQueries).toHaveLength(1);
  });
});

describe("GET /api/uci/institutions/name", () => {
  function call(name: string) {
    return import("@/app/api/uci/institutions/name/route").then(({ GET }) =>
      GET(new NextRequest(`http://localhost/api/uci/institutions/name?name=${encodeURIComponent(name)}`)),
    );
  }

  it("rejects a missing or oversized name without touching the database", async () => {
    expect((await call("")).status).toBe(400);
    expect((await call("x".repeat(192))).status).toBe(400);
    expect(dbMock.uciInstitution.findFirst).not.toHaveBeenCalled();
  });

  it("bounds records, programmes and events", async () => {
    dbMock.uciInstitution.findFirst.mockResolvedValue({
      id: "i1",
      canonicalName: "Example University",
      asWritten: "[]",
      cityNotes: "[]",
      country: "Testland",
      institutionType: "UNIVERSITY",
      priorityCohort: false,
      officialWebsite: null,
      status: "DISCOVERED",
      records: [],
      programmes: [],
    });
    const res = await call("Example University");
    expect(res.status).toBe(200);
    const args = dbMock.uciInstitution.findFirst.mock.calls[0][0];
    expect(args.include.records.take).toBe(500);
    expect(args.include.programmes.take).toBe(400);
    expect(dbMock.uciVerificationEvent.findMany.mock.calls[0][0].take).toBe(100);
    expect((await res.json()).truncated).toEqual({ records: false, programmes: false, events: false });
  });

  it("reports truncation when a cap is reached", async () => {
    dbMock.uciInstitution.findFirst.mockResolvedValue({
      id: "i1",
      canonicalName: "Example University",
      asWritten: "[]",
      cityNotes: "[]",
      country: "Testland",
      institutionType: "UNIVERSITY",
      priorityCohort: false,
      officialWebsite: null,
      status: "DISCOVERED",
      records: Array.from({ length: 500 }, (_, i) => ({ id: `r${i}` })),
      programmes: Array.from({ length: 400 }, (_, i) => ({ id: `p${i}` })),
    });
    dbMock.uciVerificationEvent.findMany.mockResolvedValue(Array.from({ length: 100 }, (_, i) => ({ id: `e${i}` })));
    const body = await (await call("Example University")).json();
    expect(body.truncated).toEqual({ records: true, programmes: true, events: true });
  });
});
