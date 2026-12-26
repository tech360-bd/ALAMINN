/**
 * CSRF guard — unit tests for src/lib/security/csrf.ts
 *
 * The guard is the single control that protects every cookie-authenticated
 * mutation, so each branch of its decision table is pinned here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SAFE_METHODS,
  SESSION_COOKIE_NAMES,
  allowedRequestHosts,
  checkCsrf,
  requestHasSessionCookie,
  verifySameOrigin,
} from "@/lib/security/csrf";

function request(
  method: string,
  headers: Record<string, string> = {},
  url = "https://alaminn.info/api/v1/admin/users",
) {
  return { method, url, headers: new Headers(headers) };
}

describe("requestHasSessionCookie", () => {
  it("recognises every session cookie", () => {
    for (const name of SESSION_COOKIE_NAMES) {
      expect(requestHasSessionCookie(`${name}=abc`)).toBe(true);
      expect(requestHasSessionCookie(`theme=dark; ${name}=abc; locale=en`)).toBe(true);
      expect(requestHasSessionCookie(`${name} = abc`)).toBe(true);
    }
  });

  it("does not match look-alike names or absent cookies", () => {
    expect(requestHasSessionCookie(null)).toBe(false);
    expect(requestHasSessionCookie("")).toBe(false);
    expect(requestHasSessionCookie("not_auth_token=1; alo_session_backup=2; xauth_token=3")).toBe(false);
  });
});

describe("allowedRequestHosts", () => {
  // Pin both env inputs the guard reads: CI/production shells export
  // NEXT_PUBLIC_SITE_URL=https://alaminn.info, which legitimately adds that
  // host (see the dedicated test below) and must not leak into the exact-set
  // assertions that pin Host / forwarded-host handling.
  beforeEach(() => {
    vi.stubEnv("TRUST_PROXY", undefined);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("includes the configured public site URL host when one is set", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://alaminn.info");
    expect(
      allowedRequestHosts(new Headers({ host: "127.0.0.1:3000" })),
    ).toEqual(["127.0.0.1:3000", "alaminn.info"]);
    // TLS-terminated deployments: the browser Origin is the public host even
    // though the app itself only sees the loopback Host.
    expect(
      verifySameOrigin(
        new Headers({ host: "127.0.0.1:3000", origin: "https://alaminn.info" }),
      ),
    ).toEqual({ ok: true, reason: "same_origin" });
  });

  it("ignores X-Forwarded-Host unless a trusted proxy is explicitly enabled", () => {
    const headers = new Headers({ host: "alaminn.info", "x-forwarded-host": "www.alaminn.info, internal" });
    expect(allowedRequestHosts(headers, new URL("https://alaminn.info/x"))).toEqual(["alaminn.info"]);
    vi.stubEnv("TRUST_PROXY", "true");
    const hosts = allowedRequestHosts(headers, new URL("https://alaminn.info/x"));
    expect(hosts).toContain("alaminn.info");
    expect(hosts).toContain("www.alaminn.info");
    // Only the first (proxy-set) forwarded host is trusted; appended values
    // may be attacker-controlled and must never become allowed origins.
    expect(hosts).not.toContain("internal");
  });

  it("rejects malformed host headers and forged forwarded-host chains", () => {
    vi.stubEnv("TRUST_PROXY", "true");
    expect(
      allowedRequestHosts(new Headers({ host: "alaminn.info:not-a-port" })),
    ).toEqual([]);
    const chained = verifySameOrigin(
      new Headers({
        host: "127.0.0.1:3000",
        "x-forwarded-host": "alaminn.info, evil.example",
        origin: "https://evil.example",
      }),
    );
    expect(chained).toEqual({ ok: false, reason: "origin_mismatch" });
  });
});

describe("verifySameOrigin", () => {
  const base = { host: "alaminn.info" };

  // Same env isolation as allowedRequestHosts above: a shell-provided
  // NEXT_PUBLIC_SITE_URL must not turn alaminn.info into an allowed origin
  // for requests that arrive on any other Host.
  beforeEach(() => {
    vi.stubEnv("TRUST_PROXY", undefined);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("accepts Sec-Fetch-Site same-origin and none", () => {
    for (const value of ["same-origin", "none", "Same-Origin"]) {
      expect(verifySameOrigin(new Headers({ ...base, "sec-fetch-site": value }))).toEqual({ ok: true, reason: "same_origin" });
    }
  });

  it("rejects Sec-Fetch-Site cross-site and same-site", () => {
    for (const value of ["cross-site", "same-site"]) {
      expect(verifySameOrigin(new Headers({ ...base, "sec-fetch-site": value }))).toEqual({ ok: false, reason: "cross_site" });
    }
  });

  it("accepts an Origin whose host matches the request", () => {
    expect(verifySameOrigin(new Headers({ ...base, origin: "https://alaminn.info" }))).toEqual({ ok: true, reason: "same_origin" });
    expect(
      verifySameOrigin(new Headers({ host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" })),
    ).toEqual({ ok: true, reason: "same_origin" });
  });

  it("rejects an Origin from another host or a non-http scheme", () => {
    for (const origin of [
      "https://evil.example",
      "https://alaminn.info.evil.example",
      "https://evil.example/alaminn.info",
      "null",
      "file://alaminn.info",
      "not a url",
    ]) {
      expect(verifySameOrigin(new Headers({ ...base, origin })), origin).toEqual({ ok: false, reason: "origin_mismatch" });
    }
  });

  it("compares hosts, not schemes (HSTS covers the http:// downgrade)", () => {
    // A request forwarded as http:// by a TLS-terminating proxy must keep
    // working, and HSTS (preload) stops a browser from loading the plain-HTTP
    // copy of this host in the first place.
    expect(verifySameOrigin(new Headers({ ...base, origin: "http://alaminn.info" }))).toEqual({ ok: true, reason: "same_origin" });
  });

  it("falls back to Referer when Origin is absent", () => {
    expect(verifySameOrigin(new Headers({ ...base, referer: "https://alaminn.info/admin/users" }))).toEqual({ ok: true, reason: "same_origin" });
    expect(verifySameOrigin(new Headers({ ...base, referer: "https://evil.example/x" }))).toEqual({ ok: false, reason: "origin_mismatch" });
  });

  it("treats a missing Origin/Referer/Sec-Fetch-Site according to strictness", () => {
    expect(verifySameOrigin(new Headers(base), { strict: true })).toEqual({ ok: false, reason: "missing_origin" });
    expect(verifySameOrigin(new Headers(base), { strict: false })).toEqual({ ok: true, reason: "no_browser_headers" });
    expect(verifySameOrigin(new Headers(base))).toEqual({ ok: true, reason: "no_browser_headers" });
  });

  it("treats a forged X-Forwarded-Host as untrusted unless TRUST_PROXY is enabled", () => {
    const headers = new Headers({ host: "127.0.0.1:3000", "x-forwarded-host": "alaminn.info", origin: "https://alaminn.info" });
    vi.stubEnv("TRUST_PROXY", undefined);
    expect(verifySameOrigin(headers)).toEqual({ ok: false, reason: "origin_mismatch" });
    expect(
      checkCsrf(
        request("POST", { cookie: "auth_token=x", ...Object.fromEntries(headers) }, "http://127.0.0.1:3000/api/v1/admin/users"),
      ),
    ).toEqual({ ok: false, reason: "origin_mismatch" });
    vi.stubEnv("TRUST_PROXY", "true");
    expect(verifySameOrigin(headers)).toEqual({ ok: true, reason: "same_origin" });
    vi.unstubAllEnvs();
  });
});

describe("checkCsrf", () => {
  it("never blocks safe methods, whatever the headers say", () => {
    for (const method of SAFE_METHODS) {
      expect(checkCsrf(request(method, { cookie: "auth_token=x", origin: "https://evil.example", "sec-fetch-site": "cross-site" }))).toEqual({
        ok: true,
        reason: "safe_method",
      });
    }
  });

  it("never blocks requests without a session cookie", () => {
    expect(checkCsrf(request("POST", { origin: "https://evil.example" }))).toEqual({ ok: true, reason: "no_session_cookie" });
  });

  it("rejects a cookie-authenticated mutation with no same-origin evidence", () => {
    expect(checkCsrf(request("POST", { cookie: "auth_token=x" }))).toEqual({ ok: false, reason: "missing_origin" });
    expect(checkCsrf(request("DELETE", { cookie: "alo_session=x", host: "alaminn.info" }))).toEqual({ ok: false, reason: "missing_origin" });
  });

  it("rejects a cookie-authenticated mutation from another origin", () => {
    expect(checkCsrf(request("POST", { cookie: "auth_token=x", origin: "https://evil.example" }))).toEqual({ ok: false, reason: "origin_mismatch" });
    expect(checkCsrf(request("PUT", { cookie: "auth_token=x", "sec-fetch-site": "cross-site" }))).toEqual({ ok: false, reason: "cross_site" });
    expect(checkCsrf(request("PATCH", { cookie: "auth_token=x", referer: "https://evil.example/page" }))).toEqual({ ok: false, reason: "origin_mismatch" });
  });

  it("accepts a cookie-authenticated mutation from this origin", () => {
    expect(
      checkCsrf(request("POST", { cookie: "auth_token=x", host: "alaminn.info", origin: "https://alaminn.info" })),
    ).toEqual({ ok: true, reason: "same_origin" });
    expect(
      checkCsrf(request("POST", { cookie: "alo_session=x", host: "alaminn.info", "sec-fetch-site": "same-origin" })),
    ).toEqual({ ok: true, reason: "same_origin" });
  });

  it("is case-insensitive about the method", () => {
    expect(checkCsrf(request("post", { cookie: "auth_token=x" }))).toEqual({ ok: false, reason: "missing_origin" });
  });
});
