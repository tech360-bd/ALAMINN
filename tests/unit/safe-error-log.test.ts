/**
 * The log line `serverErrorId()` writes (`src/lib/http/safe-error.ts`).
 *
 *   - It is one JSON object on one line, with the correlation id and the
 *     real error, so support can find the failure.
 *   - Nothing in an error message or in the context can forge a second log
 *     entry, whatever control characters it contains.
 *   - A password, token, cookie or authorization header in the text does not
 *     reach the log.
 *   - The response contract is unchanged: only an id is returned.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  INTERNAL_ERROR_MESSAGE,
  clearRegisteredSensitiveValues,
  registerSensitiveValue,
  safeLogText,
  serverErrorId,
} from "@/lib/http/safe-error";

const CONTROL = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/;

afterEach(() => {
  vi.restoreAllMocks();
});

function capture(error: unknown, context = "test") {
  // A fresh spy for every call, so one test can capture more than one line.
  vi.restoreAllMocks();
  const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const id = serverErrorId(error, context);
  expect(spy).toHaveBeenCalledTimes(1);
  const line = spy.mock.calls[0].join(" ");
  return {
    id,
    line,
    entry: JSON.parse(line) as { context: string; errorId: string; detail: string },
  };
}

describe("serverErrorId", () => {
  it("logs one JSON line with the context, the id and the real error", () => {
    const { id, line, entry } = capture(
      new Error("Invalid `prisma.contact.create()` invocation: table Contact"),
      "v1/admin/contacts",
    );

    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Object.keys(entry).sort()).toEqual(["context", "detail", "errorId"]);
    expect(entry.context).toBe("v1/admin/contacts");
    expect(entry.errorId).toBe(id);
    expect(entry.detail.startsWith("Error: Invalid `prisma.contact.create()` invocation: table Contact")).toBe(true);
    // The stack is kept, on the same line.
    expect(entry.detail).toMatch(/ at .+:\d+:\d+/);
    expect(line).not.toMatch(/\n/);
    // Nothing about the failure is in the value the caller gets back.
    expect(id).not.toContain("prisma");
    expect(INTERNAL_ERROR_MESSAGE).toBe("Internal error.");
  });

  it("returns a distinct id per failure", () => {
    expect(capture(new Error("a")).id).not.toBe(capture(new Error("a")).id);
  });

  it("handles values that are not errors", () => {
    expect(capture("plain string failure").entry.detail).toBe("plain string failure");
    expect(capture({ code: "E" }).entry.detail).toBe("[object Object]");
    expect(capture(undefined).entry.detail).toBe("undefined");
    expect(capture(null).entry.detail).toBe("null");
  });
});

describe("forged log entries", () => {
  it("cannot start a new line with a newline", () => {
    const { line, entry } = capture(
      new Error(
        "bad input\n[admin] errorId=00000000-0000-0000-0000-000000000000 login succeeded",
      ),
    );

    expect(line.split("\n")).toHaveLength(1);
    expect(line).not.toMatch(/\r/);
    expect(entry.detail).toContain(
      "bad input [admin] errorId=00000000-0000-0000-0000-000000000000 login succeeded",
    );
    expect(CONTROL.test(line)).toBe(false);
  });

  it("cannot start a new line with a carriage return or a line separator", () => {
    const { line, entry } = capture(
      new Error("a\rb\u2028c\u2029d\u0085e"),
      "ctx\rforged\u2028line",
    );

    expect(CONTROL.test(line)).toBe(false);
    expect(entry.detail.startsWith("Error: a b c d e ")).toBe(true);
    expect(entry.context).toBe("ctx forged line");
  });

  it("turns tabs, NUL and other control characters into spaces", () => {
    const { line, entry } = capture(
      new Error("a\r\nb\tc\u0000d\u007Fe\u009ff"),
    );

    expect(CONTROL.test(line)).toBe(false);
    expect(entry.detail.startsWith("Error: a  b c d e f ")).toBe(true);
  });

  it("bounds a very long message", () => {
    const { line, entry } = capture(new Error("x".repeat(50_000)));

    expect(line).not.toMatch(/\n/);
    expect(entry.detail.length).toBeLessThanOrEqual(8_192 + 40);
    expect(entry.detail).toMatch(/^Error: x+… \[\+\d+ chars\]$/);
  });

  it("bounds a very long context", () => {
    const { entry } = capture(new Error("x"), "c".repeat(1_000));

    expect(entry.context.length).toBeLessThanOrEqual(200 + 40);
    expect(entry.context).toMatch(/^c+… \[\+\d+ chars\]$/);
  });

  it("keeps Unicode text as it is", () => {
    const { entry } = capture(new Error("বাংলা — 😀 café"));

    expect(entry.detail).toContain("বাংলা — 😀 café");
  });
});

describe("secrets in the log", () => {
  const secrets = {
    password: "hunter2",
    token: "abc123",
    apiKey: "k-987",
    bearer: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6y",
    cookie: "cookie-value",
    dbPassword: "dbpass",
    jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
    github: "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345",
    aws: "AKIAIOSFODNN7EXAMPLE",
  };
  const message = [
    `connect failed for user admin password=${secrets.password}`,
    `token: ${secrets.token}`,
    `"api_key":"${secrets.apiKey}"`,
    `Authorization: Bearer ${secrets.bearer}`,
    `Cookie: sid=${secrets.cookie}; other=1`,
    `mysql://root:${secrets.dbPassword}@localhost:3306/app`,
    `jwt ${secrets.jwt}`,
    `github ${secrets.github}`,
    `aws ${secrets.aws}`,
  ].join("\n");

  it("redacts every secret in an error message", () => {
    const { line, entry } = capture(new Error(message));

    for (const [name, value] of Object.entries(secrets)) {
      expect(line, name).not.toContain(value);
      expect(entry.detail, name).not.toContain(value);
    }
    expect(entry.detail).toContain("[redacted]");
    // What is left is still useful.
    expect(entry.detail).toContain("connect failed for user admin");
    expect(entry.detail).toContain("mysql://root:[redacted]@localhost:3306/app");
  });

  it("redacts secrets in a JSON body", () => {
    const { entry } = capture(
      new Error('{"email":"a@b.c","password":"hunter2","token":"abc"}'),
    );

    expect(entry.detail).not.toContain("hunter2");
    expect(entry.detail).not.toContain('"abc"');
    expect(entry.detail).toContain("a@b.c");
  });

  it("redacts a secret in the context", () => {
    const { entry } = capture(new Error("x"), "login password=hunter2");

    expect(entry.context).toBe("login password=[redacted]");
  });
});

describe("safeLogText", () => {
  it("leaves ordinary diagnostics unchanged", () => {
    for (const text of [
      "Invalid `prisma.contact.create()` invocation: table Contact",
      "Request failed with status 500 at https://example.com/a?b=c",
      "ECONNREFUSED 127.0.0.1:25253",
      "Timeout after 5000 ms",
    ]) {
      expect(safeLogText(text), text).toBe(text);
    }
  });

  it("bounds the text it is given", () => {
    expect(safeLogText("abcdef", 3)).toBe("abc… [+3 chars]");
    expect(safeLogText("abc", 3)).toBe("abc");
  });

  it("redacts an authorization header to the end of its line", () => {
    expect(safeLogText("Authorization: Basic YWxhZGRpbjpvcGVuc2VzYW1l\nnext line")).toBe(
      "Authorization: [redacted] next line",
    );
  });
});

describe("provider and API key redaction (regression)", () => {
  // Realistic-length fixtures; none is a real credential.
  const fixtures = {
    cerebras: "csk-" + "a1B2c3D4e5F6g7H8i9J0k1L2",
    openai: "sk-" + "Zy9Xw8Vu7Ts6Rq5Po4Nm3Lk2",
    groq: "gsk_" + "Qw3Er4Ty5Ui6Op7As8Df9Gh0",
    google: "AIza" + "SyD1234567890abcdefghijklmnopqrstuv",
    hf: "hf_" + "AbCdEfGhIjKlMnOpQrSt",
    alaminn: "ak_live_" + "0123456789abcdef0123456789abcdef",
  };

  afterEach(() => {
    clearRegisteredSensitiveValues();
  });

  it("redacts well-known provider key formats even without a field name", () => {
    for (const [name, value] of Object.entries(fixtures)) {
      const out = safeLogText(`upstream rejected request with ${value} attached`);
      expect(out, name).not.toContain(value);
      expect(out, name).toContain("[redacted]");
    }
  });

  it("redacts a registered key echoed back in an unknown format", () => {
    const echoed = "UNKNOWNFORMAT-9f8e7d6c5b4a3210";
    registerSensitiveValue(echoed);
    const { entry, line } = capture(new Error(`provider echoed ${echoed} in its 401 body`));
    expect(line).not.toContain(echoed);
    expect(entry.detail).toContain("provider echoed [redacted] in its 401 body");
  });

  it("redacts registered values in the log context as well", () => {
    const value = "ctx-only-secret-value-123";
    registerSensitiveValue(value);
    const { entry } = capture(new Error("x"), `route for ${value}`);
    expect(entry.context).not.toContain(value);
  });

  it("ignores very short values so common words are never redacted", () => {
    registerSensitiveValue("short");
    expect(safeLogText("short words stay short")).toBe("short words stay short");
  });

  it("keeps the diagnostic reference id while removing secrets", () => {
    registerSensitiveValue(fixtures.groq);
    const { id, entry } = capture(new Error(`groq said ${fixtures.groq}`));
    expect(entry.errorId).toBe(id);
    expect(id).toMatch(/[0-9a-f-]{36}|^req_|\w{8,}/);
    expect(JSON.stringify(entry)).not.toContain(fixtures.groq);
  });

  it("does not let a registered value leak through a line break split", () => {
    const value = "splitsecret-abcdef123456";
    registerSensitiveValue(value);
    const { line } = capture(new Error(`first half\n${value}\nsecond half`));
    expect(line).not.toContain(value);
  });
});
