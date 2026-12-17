import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { INTEGRATIONS, INTEGRATION_BY_ID, INTEGRATION_CATEGORIES, isConnectable } from "@/lib/integrations/registry";
import { testIntegration, setConnectorProbeForTests, type ConnectorProbeFn } from "@/lib/integrations/connectors";

describe("integration registry", () => {
  it("has unique ids and valid categories for every entry", () => {
    const ids = new Set(INTEGRATIONS.map(i => i.id));
    expect(ids.size).toBe(INTEGRATIONS.length);
    for (const i of INTEGRATIONS) {
      expect(INTEGRATION_BY_ID[i.id]).toBe(i);
      expect(INTEGRATION_CATEGORIES).toContain(i.category);
      expect(i.url).toMatch(/^https:\/\//);
      expect(i.integrationNote.length).toBeGreaterThan(10);
    }
  });
  it("only adapter/service modes are connectable and expose fields", () => {
    for (const i of INTEGRATIONS) {
      if (isConnectable(i.mode)) { expect(i.fields?.length).toBeGreaterThan(0); expect(i.connector).toBeTruthy(); }
      else { expect(i.connector).toBeUndefined(); }
    }
  });
  it("excludes offensive tooling and flags the dead link", () => {
    expect(INTEGRATION_BY_ID["wifi-cracker"].mode).toBe("excluded");
    expect(INTEGRATION_BY_ID["ai-marketing-crm"].mode).toBe("unavailable");
  });
  it("documents the licensing boundary for every copyleft project (no silent vendoring)", () => {
    // We never copy GPL/AGPL code. An HTTP adapter that talks to a copyleft
    // *service* is fine, but the note must make the boundary explicit.
    for (const i of INTEGRATIONS) {
      if (/GPL|AGPL/.test(i.license)) {
        expect(i.integrationNote).toMatch(/self-host|separately|not vendored|not copied|no agpl|no gpl|api contract|external|not embedded|workstation|mobile client|desktop/i);
      }
    }
  });
});

describe("connection connectors", () => {
  let probeMock: ReturnType<typeof vi.fn<ConnectorProbeFn>>;
  const makeResp = (body: string, status: number) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(body),
  });
  beforeEach(() => {
    probeMock = vi.fn<ConnectorProbeFn>();
    setConnectorProbeForTests(probeMock);
  });
  afterEach(() => { setConnectorProbeForTests(null); });

  it("fails closed without credentials", async () => {
    const r = await testIntegration(INTEGRATION_BY_ID["httpsms"], {});
    expect(r.ok).toBe(false); expect(probeMock).not.toHaveBeenCalled();
  });
  it("reports a valid httpSMS key", async () => {
    probeMock.mockResolvedValue(makeResp("{}", 200));
    const r = await testIntegration(INTEGRATION_BY_ID["httpsms"], { apiKey: "xsms-test" });
    expect(r.ok).toBe(true);
    const [url, , opts] = probeMock.mock.calls[0];
    expect(String(url)).toContain("/v1/users/me");
    expect(opts.requireHttps).toBe(true);
  });
  it("keeps Elastic Email and Textbelt API keys out of URL query strings", async () => {
    probeMock.mockResolvedValue(makeResp("{}", 200));
    if (INTEGRATION_BY_ID["elastic-email"]) {
      await testIntegration(INTEGRATION_BY_ID["elastic-email"], { apiKey: "ee-secret-123" });
      const [url, init] = probeMock.mock.calls.at(-1)!;
      expect(url).not.toContain("ee-secret-123");
      expect(init.headers?.["X-ElasticEmail-ApiKey"]).toBe("ee-secret-123");
    }
    if (INTEGRATION_BY_ID["textbelt"]) {
      await testIntegration(INTEGRATION_BY_ID["textbelt"], { apiKey: "tb-secret-456" });
      const [url, init] = probeMock.mock.calls.at(-1)!;
      expect(url).not.toContain("tb-secret-456");
      expect(init.method).toBe("POST");
    }
  });
  it("rejects 3xx redirect responses from connector probes", async () => {
    probeMock.mockResolvedValue(makeResp("{}", 302));
    const r = await testIntegration(INTEGRATION_BY_ID["dify"], { baseUrl: "https://dify.example.com/" });
    expect(r.ok).toBe(false);
    expect(r.status).toBeUndefined();
    for (const [url] of probeMock.mock.calls) {
      expect(url.startsWith("https://dify.example.com")).toBe(true);
    }
  });
  it("treats unauthorized as a failed test", async () => {
    probeMock.mockResolvedValue(makeResp("{}", 401));
    const r = await testIntegration(INTEGRATION_BY_ID["openrouter"], { apiKey: "sk-or-bad" });
    expect(r.ok).toBe(false); expect(r.status).toBe(401);
  });
  it("blocks the cloud metadata endpoint", async () => {
    const r = await testIntegration(INTEGRATION_BY_ID["opensms"], { baseUrl: "http://169.254.169.254" });
    expect(r.ok).toBe(false); expect(probeMock).not.toHaveBeenCalled();
  });
  it("rejects non-http protocols", async () => {
    const r = await testIntegration(INTEGRATION_BY_ID["opensms"], { baseUrl: "file:///etc/passwd" });
    expect(r.ok).toBe(false); expect(probeMock).not.toHaveBeenCalled();
  });
  it("confirms a reachable generic self-hosted service", async () => {
    probeMock.mockResolvedValue(makeResp("{}", 200));
    const r = await testIntegration(INTEGRATION_BY_ID["dify"], { baseUrl: "https://dify.example.com/" });
    expect(r.ok).toBe(true);
    expect(String(probeMock.mock.calls[0][0])).toBe("https://dify.example.com/health");
  });
  it("returns a clear failure for reference/desktop integrations", async () => {
    const r = await testIntegration(INTEGRATION_BY_ID["kdenlive"], {});
    expect(r.ok).toBe(false); expect(probeMock).not.toHaveBeenCalled();
  });
});

describe("ALO Education source-of-truth connector", () => {
  let probeMock: ReturnType<typeof vi.fn<ConnectorProbeFn>>;
  const makeResp = (status: number) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({}),
  });
  beforeEach(() => {
    probeMock = vi.fn<ConnectorProbeFn>();
    setConnectorProbeForTests(probeMock);
  });
  afterEach(() => { setConnectorProbeForTests(null); });

  it("is registered as the Education Services adapter with a dedicated connector", () => {
    const def = INTEGRATION_BY_ID["alo-education"];
    expect(def).toBeTruthy();
    expect(def.mode).toBe("adapter");
    expect(def.category).toBe("Education Services");
    expect(def.connector).toBe("alo-education");
    expect(INTEGRATION_CATEGORIES).toContain("Education Services");
    expect(def.integrationNote).toMatch(/referral|PII/i);
  });

  it("probes the referral destination endpoint first and reports success", async () => {
    probeMock.mockResolvedValue(makeResp(200));
    const r = await testIntegration(INTEGRATION_BY_ID["alo-education"], { baseUrl: "https://aloeducation.com/" });
    expect(r.ok).toBe(true);
    expect(String(probeMock.mock.calls[0][0])).toBe("https://aloeducation.com/student/register");
    expect(r.message).toContain("Referral destination endpoint is live");
  });

  it("falls through to other paths when the register endpoint errors", async () => {
    probeMock
      .mockResolvedValueOnce(makeResp(500))
      .mockResolvedValueOnce(makeResp(200));
    const r = await testIntegration(INTEGRATION_BY_ID["alo-education"], {});
    expect(r.ok).toBe(true);
    expect(String(probeMock.mock.calls[1][0])).toBe("https://aloeducation.com/api/health");
  });

  it("defaults to the official ALO Education base URL", async () => {
    probeMock.mockResolvedValue(makeResp(200));
    const r = await testIntegration(INTEGRATION_BY_ID["alo-education"], {});
    expect(r.ok).toBe(true);
    expect(String(probeMock.mock.calls[0][0])).toBe("https://aloeducation.com/student/register");
  });

  it("treats credential rejection as a failed test", async () => {
    probeMock.mockResolvedValue(makeResp(401));
    const r = await testIntegration(INTEGRATION_BY_ID["alo-education"], { apiKey: "super-secret-key" });
    expect(r.ok).toBe(false); expect(r.status).toBe(401);
    expect(r.message).not.toContain("super-secret-key");
  });

  it("fails closed on unreachable hosts without leaking secrets", async () => {
    probeMock.mockRejectedValue(new TypeError("fetch failed"));
    const r = await testIntegration(INTEGRATION_BY_ID["alo-education"], { apiKey: "super-secret-key" });
    expect(r.ok).toBe(false);
    expect(r.message).not.toContain("super-secret-key");
    expect(r.message).toContain("Referral handoffs will still be recorded and retried");
  });

  it("blocks the cloud metadata endpoint and non-http protocols", async () => {
    const r1 = await testIntegration(INTEGRATION_BY_ID["alo-education"], { baseUrl: "http://169.254.169.254" });
    const r2 = await testIntegration(INTEGRATION_BY_ID["alo-education"], { baseUrl: "file:///etc/passwd" });
    expect(r1.ok).toBe(false); expect(probeMock).not.toHaveBeenCalled();
    expect(r2.ok).toBe(false); expect(probeMock).not.toHaveBeenCalled();
  });
});
