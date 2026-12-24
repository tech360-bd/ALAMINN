import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

const ROOT = resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

describe("Phase C — proxy header contract and pinned-outbound regression guards", () => {
  it("every checked-in reverse-proxy template overwrites X-Forwarded-Host and X-Forwarded-For", () => {
    const templates = ["Caddyfile", "deploy/nginx-alaminn-info.conf", "deploy/ols-vhost.conf"];
    for (const file of templates) {
      const text = read(file);
      expect(text, `${file} must overwrite X-Forwarded-Host`).toMatch(/X-Forwarded-Host/i);
      expect(text, `${file} must not append client-supplied X-Forwarded-For`)
        .not.toContain("$proxy_add_x_forwarded_for");
      expect(text, `${file} must set X-Real-IP`).toMatch(/X-Real-IP/i);
    }
    expect(read("Caddyfile")).toContain("header_up X-Forwarded-Host {host}");
    expect(read("deploy/nginx-alaminn-info.conf")).toContain("proxy_set_header X-Forwarded-Host $host;");
    expect(read("deploy/nginx-alaminn-info.conf")).toContain("return 444;");
    expect(read("deploy/ols-vhost.conf")).toContain("header                   X-Forwarded-Host $HOST");
  });

  it("a proxy-overwritten X-Forwarded-Host blocks forged CSRF origins when TRUST_PROXY=true", async () => {
    vi.stubEnv("TRUST_PROXY", "true");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://alaminn.info");
    try {
      const { verifySameOrigin } = await import("@/lib/security/csrf");
      const headers = new Headers({
        host: "127.0.0.1:3056",
        "x-forwarded-host": "alaminn.info",
        origin: "https://evil.example",
      });
      expect(verifySameOrigin(headers)).toEqual({ ok: false, reason: "origin_mismatch" });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("AI router contains no unpinned fetch() calls and SSRF module has no test-only hook", () => {
    const router = read("src/lib/ai/free-router.ts");
    expect(router).not.toMatch(/\bfetch\s*\(/);
    expect(router).toContain("pinnedConfiguredRequest");
    const ssrf = read("src/lib/security/ssrf.ts");
    expect(ssrf).not.toContain("__ALAMINN_TEST_SSRF_FETCH__");
  });
});
