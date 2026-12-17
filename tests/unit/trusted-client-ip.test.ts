import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import * as ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clientIp, isTrustedProxyEnabled, normalizeProxyIpHeaders } from "@/lib/auth/ratelimit";

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function forwardedHeaderReads(path: string): string[] {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const reads: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "get" &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text.toLowerCase() === "x-forwarded-for"
    ) {
      reads.push(relative(process.cwd(), path));
    }
    if (
      ts.isElementAccessExpression(node) &&
      node.argumentExpression &&
      ts.isStringLiteral(node.argumentExpression) &&
      node.argumentExpression.text.toLowerCase() === "x-forwarded-for"
    ) {
      reads.push(relative(process.cwd(), path));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return reads;
}

describe("reverse-proxy client IP handling", () => {
  beforeEach(() => {
    vi.stubEnv("TRUST_PROXY", "true");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed when TRUST_PROXY is unset or false (ignores spoofed X-Real-IP)", () => {
    vi.stubEnv("TRUST_PROXY", "");
    expect(isTrustedProxyEnabled()).toBe(false);
    const req = new Request("https://example.test", {
      headers: { "x-real-ip": "203.0.113.40", "x-forwarded-for": "192.0.2.90" },
    });
    expect(clientIp(req)).toBe("unknown");
    const stripped = normalizeProxyIpHeaders(req.headers);
    expect(stripped.has("x-real-ip")).toBe(false);
    expect(stripped.has("x-forwarded-for")).toBe(false);

    vi.stubEnv("TRUST_PROXY", "false");
    expect(isTrustedProxyEnabled()).toBe(false);
    expect(clientIp(req)).toBe("unknown");
  });

  it("replaces a spoofable forwarded chain with the proxy-verified address", () => {
    const headers = normalizeProxyIpHeaders(new Headers({
      "x-real-ip": "203.0.113.40",
      "x-forwarded-for": "192.0.2.90, 198.51.100.21",
    }));

    expect(headers.get("x-real-ip")).toBe("203.0.113.40");
    expect(headers.get("x-forwarded-for")).toBe("203.0.113.40");
  });

  it.each([
    ["Caddyfile", /header_up\s+X-Real-IP\s+\{remote_host\}/],
    ["deploy/nginx-alaminn-info.conf", /proxy_set_header\s+X-Real-IP\s+\$remote_addr;/],
    ["deploy/ols-vhost.conf", /header\s+X-Real-IP\s+\$REMOTE_ADDR/],
  ] as const)("keeps the checked-in app proxy overwrite in %s", (path, expression) => {
    expect(readFileSync(path, "utf8")).toMatch(expression);
  });

  it("removes caller-supplied forwarding values when the proxy address is absent or malformed", () => {
    for (const realIp of [null, "attacker-controlled", "203.0.113.40, 192.0.2.90"]) {
      const headers = new Headers({ "x-forwarded-for": "192.0.2.90" });
      if (realIp !== null) headers.set("x-real-ip", realIp);
      const normalized = normalizeProxyIpHeaders(headers);
      expect(normalized.has("x-real-ip")).toBe(false);
      expect(normalized.has("x-forwarded-for")).toBe(false);
      expect(clientIp(new Request("https://example.test", { headers: normalized }))).toBe("unknown");
    }
  });

  it("ignores X-Forwarded-For when deriving an authentication rate-limit key", () => {
    const first = new Request("https://example.test", {
      headers: { "x-real-ip": "203.0.113.41", "x-forwarded-for": "192.0.2.1" },
    });
    const forged = new Request("https://example.test", {
      headers: { "x-real-ip": "203.0.113.41", "x-forwarded-for": "192.0.2.2" },
    });

    expect(clientIp(first)).toBe("203.0.113.41");
    expect(clientIp(forged)).toBe(clientIp(first));
    expect(clientIp(new Request("https://example.test", {
      headers: { "x-real-ip": "not-an-ip", "x-forwarded-for": "192.0.2.3" },
    }))).toBe("unknown");
  });

  it("keeps application handlers from reading the caller-controlled forwarded chain", () => {
    const reads = sourceFiles(join(process.cwd(), "src")).flatMap(forwardedHeaderReads);
    expect(reads).toEqual([]);
  });
});
