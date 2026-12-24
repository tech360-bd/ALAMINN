import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertSafeOutboundUrl,
  pinnedConfiguredRequest,
  pinnedHttpRequest,
  resolveSafeConfiguredUrl,
} from "@/lib/security/ssrf";

describe("Phase B — independent SSRF / pinning verification", () => {
  beforeEach(() => vi.stubEnv("NODE_ENV", "production"));
  afterEach(() => vi.unstubAllEnvs());

  it("blocks every disallowed IP class and metadata alias for configured URLs", async () => {
    const blocked = [
      "http://127.0.0.1:8080/v1",
      "http://[::1]:8080/v1",
      "http://10.0.0.5/v1",
      "https://172.16.0.1/v1",
      "https://192.168.1.1/v1",
      "http://[fc00::1]/v1",
      "http://[fd00:ec2::254]/latest",
      "http://169.254.169.254/latest/meta-data/",
      "http://[fe80::1]/v1",
      "http://[::ffff:127.0.0.1]/v1",
      "http://[::ffff:169.254.169.254]/v1",
      "http://224.0.0.1/v1",
      "http://0.0.0.0/v1",
      "http://[::]/v1",
      "http://localhost:11434/v1",
      "http://metadata.google.internal/v1",
      "http://2130706433/v1",
      "file:///etc/passwd",
      "ftp://example.com/v1",
      "https://user:pass@example.com/v1",
      "not a url",
    ];
    for (const candidate of blocked) {
      await expect(resolveSafeConfiguredUrl(candidate), candidate).rejects.toThrow();
    }
  });

  it("allows only explicitly opted-in loopback services in production", async () => {
    await expect(resolveSafeConfiguredUrl("http://127.0.0.1:11434/v1", { allowLocalInProd: true }))
      .resolves.toMatchObject({ allowLocal: true, pinnedAddress: { address: "127.0.0.1", family: 4 } });
    await expect(resolveSafeConfiguredUrl("http://127.0.0.1:11434/v1")).rejects.toThrow(/HTTPS/);
    await expect(resolveSafeConfiguredUrl("http://10.0.0.5:11434/v1", { allowLocalInProd: true }))
      .rejects.toThrow();
  });

  it("rejects mixed public/private DNS answers and DNS resolution failures", async () => {
    await expect(
      assertSafeOutboundUrl("https://rebind.example.test/v1", {
        customLookup: async () => [
          { address: "93.184.216.34", family: 4 },
          { address: "10.0.0.10", family: 4 },
        ],
      }),
    ).rejects.toThrow(/public IP/);
    await expect(
      assertSafeOutboundUrl("https://nx.example.test/v1", {
        customLookup: async () => {
          throw new Error("ENOTFOUND");
        },
      }),
    ).rejects.toThrow(/ENOTFOUND/);
  });

  it("pins the validated IP on the actual connection and blocks redirects", async () => {
    const server = createServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
        res.end();
      } else if (req.url === "/big") {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("x".repeat(4096));
      } else {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, host: req.headers.host }));
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const ok = await pinnedConfiguredRequest(`http://127.0.0.1:${port}/ok`, {
        allowLocalInProd: true,
        maxResponseBytes: 1024,
      });
      expect(ok.status).toBe(200);
      expect(JSON.parse(ok.body.toString("utf8"))).toEqual({ ok: true, host: `127.0.0.1:${port}` });

      // Redirects are rejected by default: no second lookup, no cookie leakage.
      await expect(
        pinnedConfiguredRequest(`http://127.0.0.1:${port}/redirect`, {
          allowLocalInProd: true,
          maxResponseBytes: 1024,
        }),
      ).rejects.toMatchObject({ code: "SSRF_REDIRECT_BLOCKED" });

      await expect(
        pinnedConfiguredRequest(`http://127.0.0.1:${port}/big`, {
          allowLocalInProd: true,
          maxResponseBytes: 128,
        }),
      ).rejects.toMatchObject({ code: "RESPONSE_TOO_LARGE" });

      // Prove the pin wins over a hostile DNS answer: even if a second lookup
      // returned a public IP, the connection must go to the validated address.
      let observedHost = "";
      server.once("request", (req) => {
        if (req.url === "/pinned") observedHost = req.headers.host || "";
      });
      const pinned = await pinnedHttpRequest(`http://rebind.example.test:${port}/pinned`, {
        pinnedAddress: { address: "127.0.0.1", family: 4 },
        requireHttps: false,
        allowLocalService: true,
        customLookup: async () => [{ address: "93.184.216.34", family: 4 }],
        maxResponseBytes: 1024,
      });
      expect(pinned.status).toBe(200);
      expect(observedHost).toBe(`rebind.example.test:${port}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
