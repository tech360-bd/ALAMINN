import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const permissionState = vi.hoisted(() => ({
  denied: true,
  status: 401,
}));

vi.mock("@/lib/auth", () => ({
  requirePermission: vi.fn(async () =>
    permissionState.denied
      ? { denied: true, response: new Response(JSON.stringify({ error: "unauthorized" }), { status: permissionState.status }) }
      : { denied: false, session: { userId: "u1", role: "OWNER" } },
  ),
}));

vi.mock("@/lib/auth/mfa-challenge", () => ({
  readMfaChallengeCookie: vi.fn(() => undefined),
  verifyMfaChallengeToken: vi.fn(async () => null),
  clearMfaChallengeCookie: vi.fn((res: Response) => {
    res.headers.set("set-cookie", "admin_mfa_challenge=; Max-Age=0");
    return res;
  }),
}));

import { POST as uploadPost } from "@/app/api/v1/admin/uploads/route";
import { POST as importPost } from "@/app/api/v1/higher-study/admin/import/route";
import { POST as mfaChallengePost } from "@/app/api/v1/auth/mfa/challenge/route";

function req(url = "http://127.0.0.1:3056/api/v1/admin/uploads", body?: unknown) {
  return new NextRequest(url, {
    method: "POST",
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}

describe("security-critical route guards", () => {
  beforeEach(() => {
    permissionState.denied = true;
    permissionState.status = 401;
  });
  afterEach(() => vi.restoreAllMocks());

  it("rejects unauthenticated admin upload requests before reading the body", async () => {
    const res = await uploadPost(req());
    expect(res.status).toBe(401);
  });

  it("rejects SVG and unsupported MIME uploads even with a valid session", async () => {
    permissionState.denied = false;
    const form = new FormData();
    form.set("file", new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "x.svg", { type: "image/svg+xml" }));
    const res = await uploadPost(new NextRequest("http://127.0.0.1:3056/api/v1/admin/uploads", {
      method: "POST",
      body: form,
    }));
    expect(res.status).toBe(415);
    expect(await res.json()).toMatchObject({ errors: ["unsupported_type"] });
  });

  it("rejects content whose magic bytes do not match the declared MIME", async () => {
    permissionState.denied = false;
    const form = new FormData();
    form.set("file", new File(["not a JPEG at all"], "fake.jpg", { type: "image/jpeg" }));
    const res = await uploadPost(new NextRequest("http://127.0.0.1:3056/api/v1/admin/uploads", {
      method: "POST",
      body: form,
    }));
    expect(res.status).toBe(415);
    expect(await res.json()).toMatchObject({ errors: ["content_mismatch"] });
  });

  it("rejects bulk imports with missing/invalid fields before writing to the DB", async () => {
    permissionState.denied = false;
    const res = await importPost(
      req("http://127.0.0.1:3056/api/v1/higher-study/admin/import", { entityType: "bogus", fileName: "", rows: [] }),
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it("requires a valid MFA challenge cookie and clears it on failure", async () => {
    const res = await mfaChallengePost(req("http://127.0.0.1:3056/api/v1/auth/mfa/challenge", { code: "123456" }));
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
  });
});
