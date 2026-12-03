/**
 * Proxy-level CSRF enforcement against the real `proxy()` export.
 *
 * These tests exercise the same code path as production: a request that
 * carries a session cookie and changes state must present same-origin
 * evidence, and a request that does not carry a session cookie must not be
 * blocked.
 */
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "@/proxy";

function call(method: string, headers: Record<string, string>, path = "/api/v1/public/ping") {
  return proxy(new NextRequest(`https://alaminn.info${path}`, { method, headers }));
}

describe("proxy CSRF gate", () => {
  it("rejects a cross-site POST that carries a session cookie", async () => {
    const res = await call("POST", { cookie: "auth_token=whatever", origin: "https://evil.example" });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("csrf_rejected");
    expect(body.errors).toContain("origin_mismatch");
    // Security headers are still applied to the rejection.
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects a cross-site POST announced by Sec-Fetch-Site", async () => {
    const res = await call("POST", { cookie: "alo_session=whatever", "sec-fetch-site": "cross-site" });
    expect(res.status).toBe(403);
    expect((await res.json()).errors).toContain("cross_site");
  });

  it("rejects a cookie-authenticated mutation with no Origin, Referer or Sec-Fetch-Site", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const res = await call(method, { cookie: "auth_token=whatever" });
      expect(res.status, method).toBe(403);
      expect((await res.json()).errors).toContain("missing_origin");
    }
  });

  it("lets a same-origin mutation through", async () => {
    const res = await call("POST", { cookie: "auth_token=whatever", origin: "https://alaminn.info" });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("lets a Sec-Fetch-Site: same-origin mutation through", async () => {
    const res = await call("POST", { cookie: "alo_session=whatever", "sec-fetch-site": "same-origin" });
    expect(res.status).toBe(200);
  });

  it("does not block safe methods or requests without a session cookie", async () => {
    expect((await call("GET", { cookie: "auth_token=whatever", origin: "https://evil.example" })).status).toBe(200);
    expect((await call("HEAD", { cookie: "alo_session=whatever", "sec-fetch-site": "cross-site" })).status).toBe(200);
    expect((await call("OPTIONS", { cookie: "auth_token=whatever", origin: "https://evil.example" })).status).toBe(200);
    expect((await call("POST", { origin: "https://evil.example" })).status).toBe(200);
  });

  it("rejects before any authentication or database work on admin paths", async () => {
    // An unauthenticated cross-site POST to an admin API would normally be a
    // 401; the CSRF gate answers first, so the rejection does not depend on
    // the session store being reachable.
    const res = await call("POST", { cookie: "auth_token=stale", origin: "https://evil.example" }, "/api/v1/admin/users");
    expect(res.status).toBe(403);
  });
});
