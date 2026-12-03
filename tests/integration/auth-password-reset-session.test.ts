import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createHash } from "node:crypto";

const dbMock = {
  user: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  auditLog: {
    create: vi.fn(),
  },
  adminSession: { deleteMany: vi.fn() },
  $transaction: vi.fn(),
};

const sendTransactionalMock = vi.fn().mockResolvedValue({ ok: true });
const envState = { emailConfigured: true };
const RAW_TOKEN = "a".repeat(64);
const TOKEN_DIGEST = createHash("sha256").update(RAW_TOKEN).digest("hex");

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/email", () => ({ sendTransactional: sendTransactionalMock }));
vi.mock("@/lib/env", () => ({
  env: () => ({
    siteUrl: "https://alaminn.info",
    emailConfigured: envState.emailConfigured,
    // Password hashing reads these; keep the mock faithful to AppEnv.
    passwordScryptN: 2 ** 15,
    passwordScryptR: 8,
    passwordScryptP: 1,
    passwordScryptMaxN: 2 ** 18,
    passwordMaxConcurrency: 4,
    passwordQueueTimeoutMs: 10_000,
  }),
}));

function req(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(url, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("auth forgot/reset/session/logout routes", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    dbMock.auditLog.create.mockResolvedValue({});
    dbMock.user.update.mockResolvedValue({});
    dbMock.user.updateMany.mockResolvedValue({ count: 1 });
    dbMock.adminSession.deleteMany.mockResolvedValue({ count: 1 });
    dbMock.$transaction.mockImplementation(async (fn) => fn(dbMock));
    sendTransactionalMock.mockResolvedValue({ ok: true });
    envState.emailConfigured = true;
  });

  it("forgot-password returns non-enumerating success for unknown email", async () => {
    dbMock.user.findUnique.mockResolvedValue(null);
    const { POST } = await import("@/app/api/v1/auth/forgot-password/route");
    const res = await POST(req("http://localhost/api/v1/auth/forgot-password", { email: "nobody@example.com" }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.message).toMatch(/If the email exists/i);
    expect(dbMock.user.update).not.toHaveBeenCalled();
  });

  it("forgot-password stores only the digest of the emailed token", async () => {
    dbMock.user.findUnique.mockResolvedValue({ id: "u1", email: "user@example.com", name: "User" });
    const { POST } = await import("@/app/api/v1/auth/forgot-password/route");
    const res = await POST(req("http://localhost/api/v1/auth/forgot-password", { email: "user@example.com" }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.message).toMatch(/If the email exists/i);
    expect(json).not.toHaveProperty("token");

    // The link that was emailed contains the raw token…
    expect(sendTransactionalMock).toHaveBeenCalledTimes(1);
    const email = sendTransactionalMock.mock.calls[0][1];
    const rawToken = new URL(email.resetUrl).searchParams.get("token") ?? "";
    expect(rawToken).toMatch(/^[0-9a-f]{64}$/);

    // …but only its SHA-256 digest is persisted.
    expect(dbMock.user.update).toHaveBeenCalledTimes(1);
    const update = dbMock.user.update.mock.calls[0][0];
    expect(update.where).toEqual({ id: "u1" });
    expect(update.data.passwordResetToken).toBe(createHash("sha256").update(rawToken).digest("hex"));
    expect(update.data.passwordResetToken).not.toBe(rawToken);
    expect(update.data.passwordResetExpiresAt instanceof Date).toBe(true);
  });

  it("forgot-password stores no token when no email transport is configured", async () => {
    envState.emailConfigured = false;
    dbMock.user.findUnique.mockResolvedValue({ id: "u1", email: "user@example.com", name: "User" });
    const { POST } = await import("@/app/api/v1/auth/forgot-password/route");
    const res = await POST(req("http://localhost/api/v1/auth/forgot-password", { email: "user@example.com" }));
    expect(res.status).toBe(200);
    expect(dbMock.user.update).not.toHaveBeenCalled();
    expect(sendTransactionalMock).not.toHaveBeenCalled();
    const actions = dbMock.auditLog.create.mock.calls.map((c) => c[0].data.action);
    expect(actions).toContain("auth.password_reset_not_issued");
  });

  it("forgot-password stores no token when delivery fails", async () => {
    dbMock.user.findUnique.mockResolvedValue({ id: "u1", email: "user@example.com", name: "User" });
    sendTransactionalMock.mockResolvedValueOnce({ success: false, provider: "none" });
    const { POST } = await import("@/app/api/v1/auth/forgot-password/route");
    const res = await POST(req("http://localhost/api/v1/auth/forgot-password", { email: "user@example.com" }));
    expect(res.status).toBe(200);
    expect(dbMock.user.update).not.toHaveBeenCalled();
    const actions = dbMock.auditLog.create.mock.calls.map((c) => c[0].data.action);
    expect(actions).toContain("auth.password_reset_not_issued");
  });

  it("reset-password rejects a raw (non-digest) token and never looks it up", async () => {
    const { POST } = await import("@/app/api/v1/auth/reset-password/route");
    const res = await POST(req("http://localhost/api/v1/auth/reset-password", { token: "valid-token", password: "new-password-123" }));
    expect(res.status).toBe(400);
    expect((await res.json()).errors).toContain("token_invalid");
    expect(dbMock.user.findFirst).not.toHaveBeenCalled();
  });

  it("reset-password rejects invalid or expired token", async () => {
    dbMock.user.findFirst.mockResolvedValue(null);
    const { POST } = await import("@/app/api/v1/auth/reset-password/route");
    const res = await POST(req("http://localhost/api/v1/auth/reset-password", { token: "bad-token", password: "new-password-123" }));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.errors).toContain("token_invalid");
  });

  it("reset-password rejects malformed payload and short password", async () => {
    const { POST } = await import("@/app/api/v1/auth/reset-password/route");
    const bad = await POST(req("http://localhost/api/v1/auth/reset-password", "not-object"));
    expect(bad.status).toBe(400);
    const short = await POST(req("http://localhost/api/v1/auth/reset-password", { token: RAW_TOKEN, password: "short" }));
    expect(short.status).toBe(422);
    const shortJson = await short.json();
    expect(shortJson.errors).toContain("password_too_short");
  });

  it("reset-password stores hashed password and clears single-use token", async () => {
    dbMock.user.findFirst.mockResolvedValue({ id: "u1", email: "user@example.com" });
    const { POST } = await import("@/app/api/v1/auth/reset-password/route");
    const res = await POST(req("http://localhost/api/v1/auth/reset-password", { token: RAW_TOKEN, password: "new-password-123" }));
    expect(res.status).toBe(200);
    expect(dbMock.user.updateMany).toHaveBeenCalledTimes(1);
    const update = dbMock.user.updateMany.mock.calls[0][0];
    expect(update.where).toEqual({ id: "u1", passwordResetToken: TOKEN_DIGEST, passwordResetExpiresAt: { gt: expect.any(Date) } });
    expect(update.data.passwordResetToken).toBeNull();
    expect(update.data.passwordResetExpiresAt).toBeNull();
    expect(typeof update.data.passwordHash).toBe("string");
    expect(update.data.passwordHash).not.toBe("new-password-123");
    expect(update.data.passwordHash).toMatch(/^scrypt\$2\$/);
  });

  it("looks the token up by digest, never by its raw value", async () => {
    dbMock.user.findFirst.mockResolvedValue(null);
    const { POST } = await import("@/app/api/v1/auth/reset-password/route");
    await POST(req("http://localhost/api/v1/auth/reset-password", { token: RAW_TOKEN, password: "new-password-123" }));
    expect(dbMock.user.findFirst.mock.calls[0][0].where.passwordResetToken).toBe(TOKEN_DIGEST);
  });

  it("fails rather than reporting success when session revocation fails", async () => {
    dbMock.user.findFirst.mockResolvedValue({ id: "user-1" });
    dbMock.adminSession.deleteMany.mockRejectedValueOnce(new Error("store unavailable"));
    const { POST } = await import("@/app/api/v1/auth/reset-password/route");
    const res = await POST(req("http://localhost/api/v1/auth/reset-password", { token: RAW_TOKEN, password: "new-password-123" }));
    expect(res.status).toBe(500);
  });

  it("reset-password rejects reused token after it has been cleared", async () => {
    dbMock.user.findFirst.mockResolvedValueOnce({ id: "u1", email: "user@example.com" });
    const { POST } = await import("@/app/api/v1/auth/reset-password/route");
    const first = await POST(req("http://localhost/api/v1/auth/reset-password", { token: RAW_TOKEN, password: "new-password-123" }));
    expect(first.status).toBe(200);

    dbMock.user.findFirst.mockResolvedValueOnce(null);
    const reused = await POST(req("http://localhost/api/v1/auth/reset-password", { token: RAW_TOKEN, password: "another-password-123" }));
    expect(reused.status).toBe(400);
    const json = await reused.json();
    expect(json.errors).toContain("token_invalid");
  });
});

describe("auth session/logout routes", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("session returns 401 when no session", async () => {
    vi.doMock("@/lib/auth", () => ({ getSessionFromRequest: vi.fn().mockResolvedValue(null) }));
    const { GET } = await import("@/app/api/v1/auth/session/route");
    const res = await GET(new NextRequest("http://localhost/api/v1/auth/session"));
    expect(res.status).toBe(401);
  });

  it("logout clears auth cookie and returns ok", async () => {
    const clearSessionCookie = vi.fn().mockResolvedValue(undefined);
    vi.doMock("@/lib/auth", () => ({
      getSessionFromRequest: vi.fn().mockResolvedValue({ userId: "u1", role: "OWNER" }),
      clearSessionCookie,
    }));
    vi.doMock("@/lib/db", () => ({ db: { auditLog: { create: vi.fn().mockResolvedValue({}) } } }));
    const { POST } = await import("@/app/api/v1/auth/logout/route");
    const res = await POST(new NextRequest("http://localhost/api/v1/auth/logout", { method: "POST" }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(clearSessionCookie).toHaveBeenCalled();
  });
});
