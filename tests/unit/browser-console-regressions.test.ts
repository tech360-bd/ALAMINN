import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import nextConfig from "../../next.config";

describe("browser console regressions", () => {
  it("keeps the required permissions and permits Cloudflare Web Analytics only on its specific origins", async () => {
    const response = await proxy(new NextRequest("https://www.alaminn.info/"));
    const permissions = response.headers.get("permissions-policy")!;
    expect(permissions).toContain("microphone=(self)");
    expect(permissions).not.toMatch(/browsing-topics|interest-cohort/);
    const csp = response.headers.get("content-security-policy")!;
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'unsafe-eval' https:\/\/static\.cloudflareinsights\.com/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toContain("connect-src 'self' https://cloudflareinsights.com");
  });

  it("serves the worker with a same-origin connection policy", async () => {
    const headers = await nextConfig.headers!();
    const worker = headers.find((entry) => entry.source === "/sw.js");
    expect(worker?.headers).toContainEqual({
      key: "Content-Security-Policy",
      value: "default-src 'self'; script-src 'self'; connect-src 'self'",
    });
  });

  it("does not preload the raw portrait globally", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).not.toMatch(/rel="preload"[\s\S]*?href="\/brand\/portrait\.jpg"/);
  });
});
