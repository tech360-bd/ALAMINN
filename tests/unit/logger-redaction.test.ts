import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("structured logger redaction", () => {
  let stdout: ReturnType<typeof vi.spyOn>;
  let stderr: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LOG_LEVEL", "debug");
    stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("redacts secrets and strips log-injection control characters from metadata", async () => {
    const { logger } = await import("@/lib/logger");
    logger.info("test.event", {
      authorization: "Bearer super-secret-token",
      nested: { apiKey: "sk-live-should-not-appear \n forged=1 \u001b[31m" },
      err: new Error("failed with password=hunter2\ninjected line"),
    });

    const lines = stdout.mock.calls.map((args: unknown[]) => String(args[0]));
    expect(lines).toHaveLength(1);
    const line = lines[0]!;
    expect(line.endsWith("\n")).toBe(true);
    expect(line.trim().startsWith("{")).toBe(true);
    expect(line).not.toContain("super-secret-token");
    expect(line).not.toContain("sk-live-should-not-appear");
    expect(line).not.toContain("hunter2");
    expect(line).not.toContain("\u001b[31m");
    expect(line).toContain("[redacted]");
    expect(JSON.parse(line).message).toBe("test.event");
  });

  it("bounds hostile metadata and survives circular references", async () => {
    const { logger } = await import("@/lib/logger");
    const circular: Record<string, unknown> = { big: "x".repeat(5000) };
    circular.self = circular;
    const array = Array.from({ length: 500 }, (_, i) => `v${i}`);
    logger.error("test.bounded", { circular, array, nested: { a: { b: { c: { d: { e: { f: "deep" } } } } } } });

    const line = String(stderr.mock.calls[0]?.[0] ?? "");
    expect(line.length).toBeLessThan(10_000);
    expect(line).not.toContain("\n\n");
    expect(JSON.parse(line).level).toBe("error");
  });

  it("redacts all credential shapes across nested objects and arrays", async () => {
    const { logger } = await import("@/lib/logger");
    logger.warn("auth.audit", {
      Cookie: "alo_session=secret-cookie-value",
      "Set-Cookie": "auth_token=secret-set-cookie-value; HttpOnly",
      REFRESH_TOKEN: "refresh-secret-value",
      DATABASE_URL: "mysql://dbuser:dbpass-secret@127.0.0.1:3306/alaminn",
      PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----secret-key-body-----END PRIVATE KEY-----",
      credentials: [{ clientSecret: "nested-client-secret" }, { bearer: "nested-bearer-secret" }],
      safeCount: 42,
    });

    const line = String(stdout.mock.calls[0]?.[0] ?? "");
    for (const needle of [
      "secret-cookie-value",
      "secret-set-cookie-value",
      "refresh-secret-value",
      "dbpass-secret",
      "secret-key-body",
      "nested-client-secret",
      "nested-bearer-secret",
    ]) {
      expect(line, needle).not.toContain(needle);
    }
    expect(JSON.parse(line).safeCount).toBe(42);
  });

  it("handles unusual prototypes and __proto__ keys without prototype pollution", async () => {
    const { logger } = await import("@/lib/logger");
    const hostile = JSON.parse('{"__proto__":{"polluted":true},"status":"ok"}');
    const nullProto = Object.create(null);
    nullProto.password = "null-proto-password-secret";
    logger.info("test.prototypes", { hostile, nullProto });

    const line = String(stdout.mock.calls[0]?.[0] ?? "");
    expect(line).not.toContain("null-proto-password-secret");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(JSON.parse(line).hostile.status).toBe("ok");
  });

  it("sanitizes requestId propagated through AsyncLocalStorage", async () => {
    const { runWithRequestId } = await import("@/lib/request-context");
    const { logger } = await import("@/lib/logger");
    runWithRequestId("bad-id\nforged=1 Bearer als-secret-token", () => {
      logger.info("test.request-id");
    });

    const line = String(stdout.mock.calls[0]?.[0] ?? "");
    expect(line).not.toContain("als-secret-token");
    expect(line.split("\n")).toHaveLength(2); // one JSON line + trailing newline
    expect(JSON.parse(line).requestId).not.toContain("\n");
  });
});
