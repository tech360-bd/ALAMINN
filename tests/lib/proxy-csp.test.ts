import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const envMut = process.env as Record<string, string | undefined>;
const originalNodeEnv = envMut.NODE_ENV;

afterEach(() => {
  envMut.NODE_ENV = originalNodeEnv;
});

describe("proxy CSP hardening", () => {
  it("omits unsafe-eval in production script-src and includes nonce + strict-dynamic", async () => {
    envMut.NODE_ENV = "production";
    const res = await proxy(new NextRequest("http://localhost/"));
    const csp = res.headers.get("content-security-policy") || "";
    expect(csp).toContain("script-src 'self'");
    expect(csp).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).toContain("'unsafe-inline'"); // CSP3 fallback for legacy browsers
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("upgrade-insecure-requests");
    // nonce should also be forwarded as a request header
    expect(res.headers.get("x-nonce")).toMatch(/^[A-Za-z0-9+/=]+$/);
  });

  it("keeps unsafe-eval in development for tooling compatibility", async () => {
    envMut.NODE_ENV = "development";
    const res = await proxy(new NextRequest("http://localhost/"));
    const csp = res.headers.get("content-security-policy") || "";
    expect(csp).toContain("unsafe-eval");
    expect(csp).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
    expect(csp).toContain("'strict-dynamic'");
  });
});
