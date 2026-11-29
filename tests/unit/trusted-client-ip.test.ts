import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import * as ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { clientIp, normalizeProxyIpHeaders } from "@/lib/auth/ratelimit";
import { RateLimiter } from "@/lib/middleware/rate-limiter";

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\\.tsx?$/.test(entry.name) ? [path] : [];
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

  it("ignores Express req.ip when the trust-proxy policy is unknown and uses the socket peer", () => {
    const limiter = RateLimiter.middleware({ windowMs: 60_000, maxRequests: 1 });
    const invoke = (remoteAddress: string, reportedIp: string, forwardedFor: string) => {
      let statusCode = 200;
      let nextCalled = false;
      const response = {
        setHeader: vi.fn(),
        status(code: number) { statusCode = code; return this; },
        json: vi.fn(),
      } as unknown as Response;
      const request = {
        headers: { "x-forwarded-for": forwardedFor },
        ip: reportedIp,
        socket: { remoteAddress },
      } as unknown as Request;
      limiter(request, response, () => { nextCalled = true; });
      return { statusCode, nextCalled };
    };

    expect(invoke("198.51.100.231", "192.0.2.1", "203.0.113.1")).toEqual({ statusCode: 200, nextCalled: true });
    expect(invoke("198.51.100.231", "192.0.2.2", "203.0.113.2")).toEqual({ statusCode: 429, nextCalled: false });
    expect(invoke("198.51.100.232", "192.0.2.2", "203.0.113.2")).toEqual({ statusCode: 200, nextCalled: true });
  });

  it("keeps the complete Express IP key and does not trust forwarded spoofing", () => {
    const limiter = RateLimiter.middleware({ windowMs: 60_000, maxRequests: 1 });
    const invoke = (realIp: string, forwardedFor: string) => {
      let statusCode = 200;
      let nextCalled = false;
      const response = {
        setHeader: vi.fn(),
        status(code: number) { statusCode = code; return this; },
        json: vi.fn(),
      } as unknown as Response;
      const request = {
        headers: { "x-real-ip": realIp, "x-forwarded-for": forwardedFor },
        ip: "127.0.0.1",
        socket: { remoteAddress: "127.0.0.1" },
      } as unknown as Request;
      limiter(request, response, () => { nextCalled = true; });
      return { statusCode, nextCalled };
    };

    expect(invoke("198.51.100.221", "192.0.2.1")).toEqual({ statusCode: 200, nextCalled: true });
    expect(invoke("198.51.100.221", "192.0.2.2")).toEqual({ statusCode: 429, nextCalled: false });
    // Same last octet must not collapse two distinct addresses into one quota.
    expect(invoke("198.51.101.221", "192.0.2.2")).toEqual({ statusCode: 200, nextCalled: true });
  });
});
