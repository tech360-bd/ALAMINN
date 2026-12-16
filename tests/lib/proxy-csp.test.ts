import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const envMut = process.env as Record<string, string | undefined>;
const originalNodeEnv = envMut.NODE_ENV;

afterEach(() => {
  envMut.NODE_ENV = originalNodeEnv;
});

describe("proxy CSP hardening", () => {
  it("uses per-response nonce and omits unsafe-inline/unsafe-eval in production script-src", async () => {
    envMut.NODE_ENV = "production";
    const res = await proxy(new NextRequest("http://localhost/"));
    const csp = res.headers.get("content-security-policy") || "";
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' https:\/\/static\.cloudflareinsights\.com/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("upgrade-insecure-requests");
    // Next.js reads the overridden request header to stamp inline hydration scripts.
    expect(res.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
    expect(res.headers.get("x-middleware-request-x-nonce")).toBeTruthy();
  });

  it("keeps unsafe-eval in development for tooling compatibility", async () => {
    envMut.NODE_ENV = "development";
    const res = await proxy(new NextRequest("http://localhost/"));
    const csp = res.headers.get("content-security-policy") || "";
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'unsafe-eval'/);
    expect(csp).not.toContain("upgrade-insecure-requests");
  });
});
