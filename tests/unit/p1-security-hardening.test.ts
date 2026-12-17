import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createClient } from "@libsql/client";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyCronAuth } from "@/lib/cron-auth";
import { encryptToken, decryptToken } from "@/lib/social/crypto";
import { decideApproval, requestApproval } from "@/lib/agentos/approvals";

const envMut = process.env as Record<string, string | undefined>;
const origNodeEnv = envMut.NODE_ENV;
const origCronSecret = envMut.CRON_SECRET;
const origIntKey = envMut.INTEGRATION_ENCRYPTION_KEY;
const origAllowFallback = envMut.ALLOW_LEGACY_INTEGRATION_KEY_FALLBACK;
const origAuthSecret = envMut.AUTH_SECRET;
const origJwtSecret = envMut.JWT_SECRET;

afterEach(() => {
  envMut.NODE_ENV = origNodeEnv;
  if (origCronSecret === undefined) delete envMut.CRON_SECRET;
  else envMut.CRON_SECRET = origCronSecret;
  if (origIntKey === undefined) delete envMut.INTEGRATION_ENCRYPTION_KEY;
  else envMut.INTEGRATION_ENCRYPTION_KEY = origIntKey;
  if (origAllowFallback === undefined) delete envMut.ALLOW_LEGACY_INTEGRATION_KEY_FALLBACK;
  else envMut.ALLOW_LEGACY_INTEGRATION_KEY_FALLBACK = origAllowFallback;
  if (origAuthSecret === undefined) delete envMut.AUTH_SECRET;
  else envMut.AUTH_SECRET = origAuthSecret;
  if (origJwtSecret === undefined) delete envMut.JWT_SECRET;
  else envMut.JWT_SECRET = origJwtSecret;
});

describe("P1 security & reliability hardening", () => {
  it("enforces >= 32-byte CRON_SECRET in production", () => {
    envMut.NODE_ENV = "production";
    envMut.CRON_SECRET = "short-secret-20-byte";
    const req = new NextRequest("https://alaminn.info/api/cron/backup", {
      headers: { "x-cron-secret": "short-secret-20-byte" },
    });
    expect(verifyCronAuth(req)).toEqual({
      ok: false,
      status: 503,
      error: "CRON_SECRET must be at least 32 bytes in production",
    });

    envMut.CRON_SECRET = "this-is-a-strong-cron-secret-value";
    const okReq = new NextRequest("https://alaminn.info/api/cron/backup", {
      headers: { "x-cron-secret": "this-is-a-strong-cron-secret-value" },
    });
    expect(verifyCronAuth(okReq)).toEqual({ ok: true });
  });

  it("fails closed for v2d fallback encryption and decryption in production unless explicitly opted in", () => {
    envMut.NODE_ENV = "production";
    envMut.AUTH_SECRET = "prod-auth-secret-0123456789abcdef0123456789";
    delete envMut.INTEGRATION_ENCRYPTION_KEY;
    delete envMut.ALLOW_LEGACY_INTEGRATION_KEY_FALLBACK;

    expect(() => encryptToken("oauth-token")).toThrow(/INTEGRATION_ENCRYPTION_KEY/);

    envMut.ALLOW_LEGACY_INTEGRATION_KEY_FALLBACK = "true";
    const ct = encryptToken("oauth-token");
    expect(ct.startsWith("v2d:")).toBe(true);
    expect(decryptToken(ct)).toBe("oauth-token");

    // Once opt-in is removed, decryptToken also refuses v2d: fallback in production.
    delete envMut.ALLOW_LEGACY_INTEGRATION_KEY_FALLBACK;
    expect(decryptToken(ct)).toBeNull();
  });

  it("rejects expired AgentOS approval requests and persists decision='expired'", async () => {
    const dir = mkdtempSync(join(tmpdir(), "agentos-exp-"));
    const db = createClient({ url: `file:${join(dir, "test.db")}` });
    try {
      await db.executeMultiple(
        readFileSync("prisma/migrations/sqlite/20261102020000_agentos_foundation/migration.sql", "utf8"),
      );
      await db.executeMultiple(
        readFileSync("prisma/migrations/sqlite/20261130000000_agentos_approval_control/migration.sql", "utf8"),
      );
      const secret = "s".repeat(32);
      const t0 = new Date("2030-01-01T00:00:00.000Z");
      await requestApproval(
        db,
        secret,
        {
          id: "appr-exp-1",
          taskId: "task-1",
          action: "message.queue_for_delivery",
          payload: { draftId: "draft-1" },
          expiresAt: new Date(t0.getTime() + 10_000).toISOString(),
          requestedBy: "agent",
        },
        t0,
      );
      await expect(
        decideApproval(
          db,
          secret,
          { approvalId: "appr-exp-1", decision: "approved", decidedBy: "owner_1" },
          new Date(t0.getTime() + 60_000),
        ),
      ).rejects.toThrow(/expired/i);

      const row = (
        await db.execute({ sql: "SELECT decision FROM AgentOsApproval WHERE id = ?", args: ["appr-exp-1"] })
      ).rows[0];
      expect(row?.decision).toBe("expired");
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
