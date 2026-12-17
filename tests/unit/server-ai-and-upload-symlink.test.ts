import { Readable } from "node:stream";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const routerMock = vi.fn();
vi.mock("../../src/lib/ai/free-router", () => ({
  runFreeAiRouter: (...args: unknown[]) => routerMock(...args),
}));

import { handleAiGatewayHttp } from "../../server-ai-service";
import { GET as getPublicUpload } from "@/app/uploads/[filename]/route";

function mockHttp(method: string, url: string, headers: Record<string, string> = {}, body = "") {
  const req = Readable.from(body ? [Buffer.from(body, "utf8")] : []) as unknown as IncomingMessage;
  req.method = method;
  req.url = url;
  req.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));

  let statusCode = 200;
  const outHeaders: Record<string, string> = {};
  let rawBody = "";
  const resObj = {
    headersSent: false,
    writableEnded: false,
    writeHead(code: number, hdrs?: Record<string, string>) {
      statusCode = code;
      resObj.headersSent = true;
      if (hdrs) Object.assign(outHeaders, hdrs);
      return resObj;
    },
    end(chunk?: string | Buffer) {
      if (chunk) rawBody += chunk.toString();
      resObj.writableEnded = true;
      return resObj;
    },
  };
  const res = resObj as unknown as ServerResponse;

  return {
    req,
    res,
    result: () => ({ status: statusCode, headers: outHeaders, json: JSON.parse(rawBody || "{}") }),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  routerMock.mockReset();
});

describe("server-ai-service.ts auth isolation, header sanitization, and error status codes", () => {
  it("rejects browser-originated requests with 403 and sanitizes x-request-id", async () => {
    const { req, res, result } = mockHttp("GET", "/health", {
      Origin: "https://evil.example",
      "X-Request-ID": "bad/../../inject",
    });
    await handleAiGatewayHttp(req, res);
    const out = result();
    expect(out.status).toBe(403);
    expect(out.headers["X-Request-ID"]).not.toContain("inject");
    expect(out.headers["X-Request-ID"]).toMatch(/^[a-zA-Z0-9._-]{1,128}$/);
  });

  it("never accepts AUTH_SECRET or JWT_SECRET in place of INTERNAL_SERVICE_SECRET", async () => {
    vi.stubEnv("INTERNAL_SERVICE_SECRET", "");
    vi.stubEnv("AUTH_SECRET", "a".repeat(64));
    vi.stubEnv("JWT_SECRET", "a".repeat(64));
    const { req, res, result } = mockHttp("GET", "/models", {
      Authorization: `Bearer ${"a".repeat(64)}`,
    });
    await handleAiGatewayHttp(req, res);
    expect(result().status).toBe(401);
  });

  it("returns 400 on malformed JSON and 502 (not 400) when the AI router throws", async () => {
    const secret = "s".repeat(40);
    vi.stubEnv("INTERNAL_SERVICE_SECRET", secret);

    const badJson = mockHttp(
      "POST",
      "/api/v1/inference",
      { "x-internal-service-secret": secret },
      "{not-json",
    );
    await handleAiGatewayHttp(badJson.req, badJson.res);
    expect(badJson.result().status).toBe(400);

    routerMock.mockRejectedValueOnce(new Error("provider down"));
    const upstreamErr = mockHttp(
      "POST",
      "/api/v1/inference",
      { "x-internal-service-secret": secret },
      JSON.stringify({ prompt: "hello" }),
    );
    await handleAiGatewayHttp(upstreamErr.req, upstreamErr.res);
    const out = upstreamErr.result();
    expect(out.status).toBe(502);
    expect(out.json.error.code).toBe("UPSTREAM_ERROR");
  });
});

describe("Public upload serving symlink rejection", () => {
  it("refuses to serve symlinks pointing outside the upload directory while serving regular files", async () => {
    const root = mkdtempSync(join(tmpdir(), "alaminn-upload-symlink-"));
    try {
      const publicDir = join(root, "public");
      mkdirSync(publicDir, { recursive: true });
      const outside = join(root, "secret.txt");
      writeFileSync(outside, "TOP_SECRET_VALUE");
      symlinkSync(outside, join(publicDir, "leak.txt"));
      writeFileSync(join(publicDir, "ok.txt"), "HELLO_PUBLIC");

      vi.stubEnv("UPLOAD_STORAGE_DIR", root);

      const symRes = await getPublicUpload(
        new NextRequest("https://alaminn.info/uploads/leak.txt"),
        { params: Promise.resolve({ filename: "leak.txt" }) },
      );
      expect(symRes.status).toBe(404);
      expect(await symRes.text()).not.toContain("TOP_SECRET_VALUE");

      const okRes = await getPublicUpload(
        new NextRequest("https://alaminn.info/uploads/ok.txt"),
        { params: Promise.resolve({ filename: "ok.txt" }) },
      );
      expect(okRes.status).toBe(200);
      expect(await okRes.text()).toBe("HELLO_PUBLIC");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
