import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef0123456789";
process.env.JWT_SECRET = "test-jwt-secret-0123456789abcdef0123456789abcd";

// In-memory mock store for Setting, StaffAccount, User, StaffSession, AdminSession, VoiceAvatarSession
const settings = new Map<string, { value: string; updatedAt: Date }>();
const staffAccounts = new Map<string, Record<string, unknown>>();
const adminUsers = new Map<string, Record<string, unknown>>();
const staffSessions = new Map<string, Record<string, unknown>>();
const adminSessions = new Map<string, Record<string, unknown>>();
const voiceSessions = new Map<string, Record<string, unknown>>();
let mockSettingThrow = false;
let mockSessionDeleteThrow = false;
let mockSessionUser: { accountId: string; email: string; role: string; sessionId: string } | null = null;
let mockVerifyPasswordOk = true;

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionUser),
    createSession: vi.fn(async (accountId: string, role: string) => {
      const id = `sess-${staffSessions.size + 1}`;
      staffSessions.set(id, { id, accountId, role });
      return { token: `tok-${id}`, sessionId: id, expiresAt: new Date(Date.now() + 3600_000) };
    }),
    setSessionCookie: vi.fn(async () => {}),
  };
});

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    createToken: vi.fn(async () => "admin-jwt-token"),
    setSessionCookie: vi.fn(async () => {}),
  };
});

vi.mock("@/lib/auth/password", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/password")>();
  return {
    ...actual,
    verifyPasswordWithDummy: vi.fn(async () => mockVerifyPasswordOk),
  };
});

vi.mock("@/lib/agent/identity", () => ({
  ensureCanonicalAgentIdentity: vi.fn(async () => ({ id: "agent-1" })),
}));

function makeDbMock() {
  const dbObj = {
    setting: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) => {
        if (mockSettingThrow) throw new Error("DB unreachable");
        const row = settings.get(where.key);
        return row ? { key: where.key, value: row.value, updatedAt: row.updatedAt } : null;
      }),
      upsert: vi.fn(async ({ where, create, update }: { where: { key: string }; create: { value: string }; update: { value: string } }) => {
        const now = new Date();
        const next = settings.has(where.key) ? update.value : create.value;
        settings.set(where.key, { value: next, updatedAt: now });
        return { key: where.key, value: next, updatedAt: now };
      }),
      create: vi.fn(async ({ data }: { data: { key: string; value: string } }) => {
        if (settings.has(data.key)) {
          const err = new Error("Unique constraint failed") as Error & { code: string };
          err.code = "P2002";
          throw err;
        }
        const now = new Date();
        settings.set(data.key, { value: data.value, updatedAt: now });
        return { ...data, updatedAt: now };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { key: string; value?: string }; data: { value: string } }) => {
        const row = settings.get(where.key);
        if (!row) return { count: 0 };
        if (where.value !== undefined && row.value !== where.value) return { count: 0 };
        settings.set(where.key, { value: data.value, updatedAt: new Date() });
        return { count: 1 };
      }),
      deleteMany: vi.fn(async ({ where }: { where: { key: string | { in: string[] } } }) => {
        const keys = typeof where.key === "string" ? [where.key] : where.key.in;
        let count = 0;
        for (const k of keys) if (settings.delete(k)) count++;
        return { count };
      }),
    },
    staffAccount: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return staffAccounts.get(where.id) ?? null;
        if (where.email) return [...staffAccounts.values()].find((a) => a.email === where.email) ?? null;
        return null;
      }),
      updateMany: vi.fn(async ({ where }: { where: { id: string; isActive?: boolean; passwordHash?: string } }) => {
        const acct = staffAccounts.get(where.id);
        if (!acct) return { count: 0 };
        if (where.isActive !== undefined && acct.isActive !== where.isActive) return { count: 0 };
        if (where.passwordHash !== undefined && acct.passwordHash !== where.passwordHash) return { count: 0 };
        return { count: 1 };
      }),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return adminUsers.get(where.id) ?? null;
        if (where.email) return [...adminUsers.values()].find((a) => a.email === where.email) ?? null;
        return null;
      }),
      updateMany: vi.fn(async ({ where }: { where: { id: string; status?: string; passwordHash?: string; sessionVersion?: number } }) => {
        const u = adminUsers.get(where.id);
        if (!u) return { count: 0 };
        if (where.status && u.status !== where.status) return { count: 0 };
        if (where.passwordHash && u.passwordHash !== where.passwordHash) return { count: 0 };
        if (where.sessionVersion !== undefined && u.sessionVersion !== where.sessionVersion) return { count: 0 };
        return { count: 1 };
      }),
    },
    staffSession: {
      deleteMany: vi.fn(async ({ where }: { where: { accountId: string; id?: { not?: string } } }) => {
        if (mockSessionDeleteThrow) throw new Error("session revocation failed");
        let count = 0;
        for (const [id, s] of staffSessions) {
          if (s.accountId === where.accountId && (!where.id?.not || id !== where.id.not)) {
            staffSessions.delete(id);
            count++;
          }
        }
        return { count };
      }),
    },
    adminSession: {
      create: vi.fn(async ({ data }: { data: { id: string; userId: string } }) => {
        adminSessions.set(data.id, data);
        return data;
      }),
      deleteMany: vi.fn(async ({ where }: { where: { userId: string; id?: { not?: string } } }) => {
        if (mockSessionDeleteThrow) throw new Error("session revocation failed");
        let count = 0;
        for (const [id, s] of adminSessions) {
          if (s.userId === where.userId && (!where.id?.not || id !== where.id.not)) {
            adminSessions.delete(id);
            count++;
          }
        }
        return { count };
      }),
    },
    voiceAvatarSession: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `vs-${voiceSessions.size + 1}`;
        const row = { id, ...data };
        voiceSessions.set(id, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => voiceSessions.get(where.id) ?? null),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = voiceSessions.get(where.id);
        if (!row) throw new Error("not found");
        const updated = { ...row, ...data };
        voiceSessions.set(where.id, updated);
        return updated;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string; trustBoundary?: string; userId?: string }; data: Record<string, unknown> }) => {
        const row = voiceSessions.get(where.id);
        if (!row) return { count: 0 };
        if (where.trustBoundary && row.trustBoundary !== where.trustBoundary) return { count: 0 };
        if (where.userId !== undefined && row.userId !== where.userId) return { count: 0 };
        voiceSessions.set(where.id, { ...row, ...data });
        return { count: 1 };
      }),
    },
    uciAuditLog: { create: vi.fn(async () => ({})) },
    auditLog: { create: vi.fn(async () => ({})) },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(mockDb),
  };
  return dbObj;
}

const mockDb: ReturnType<typeof makeDbMock> = makeDbMock();
vi.mock("@/lib/db", () => ({ db: mockDb }));

const mfa = await import("@/lib/auth/mfa");
const { POST: staffLogin } = await import("@/app/api/auth/login/route");
const { POST: mfaSetup } = await import("@/app/api/auth/mfa/setup/route");
const { POST: mfaEnable } = await import("@/app/api/auth/mfa/enable/route");
const { POST: mfaVerify } = await import("@/app/api/auth/mfa/verify/route");
const { POST: mfaDisable } = await import("@/app/api/auth/mfa/disable/route");
const { POST: mfaRecovery } = await import("@/app/api/auth/mfa/recovery/route");
const { buildSandboxEnv } = await import(
  "@/lib/personal-intelligence/coding-sandbox"
);
const { executeIsolatedWorktreeProposal } = await import(
  "../../scripts/coding-sandbox-worker"
);
const { createVoiceAvatarSession, terminateVoiceAvatarSession } = await import(
  "@/lib/personal-intelligence/voice-avatar-session"
);
const { POST: publicRepPost } = await import("@/app/api/v1/public/ai-representative/route");
const { EMERGENCY_STOP_SETTING_KEY, isEmergencyStopActive } = await import(
  "@/lib/personal-intelligence/crypto-envelope"
);

import { createCipheriv, createHash, createHmac, randomBytes } from "node:crypto";

function totpAt(secretBase32: string, atMs = Date.now()): string {
  const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of secretBase32.toUpperCase()) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(atMs / 30_000)));
  const d = createHmac("sha1", Buffer.from(bytes)).update(msg).digest();
  const o = d[d.length - 1] & 0x0f;
  const b = ((d[o] & 0x7f) << 24) | ((d[o + 1] & 0xff) << 16) | ((d[o + 2] & 0xff) << 8) | (d[o + 3] & 0xff);
  return String(b % 1_000_000).padStart(6, "0");
}

let ipSeq = 1;
function jsonReq(url: string, body: unknown, opts: { ip?: string; cookie?: string } = {}) {
  const headers = new Headers({
    "content-type": "application/json",
    "x-real-ip": opts.ip ?? `203.0.113.${(ipSeq++ % 240) + 1}`,
    host: "alaminn.info",
  });
  if (opts.cookie) headers.set("cookie", opts.cookie);
  return new NextRequest(url, { method: "POST", headers, body: JSON.stringify(body) });
}

describe("P0 security hardening", () => {
  beforeEach(() => {
    vi.stubEnv("TRUST_PROXY", "true");
    settings.clear();
    staffAccounts.clear();
    adminUsers.clear();
    staffSessions.clear();
    adminSessions.clear();
    voiceSessions.clear();
    mockSettingThrow = false;
    mockSessionDeleteThrow = false;
    mockSessionUser = null;
    mockVerifyPasswordOk = true;
    delete process.env.MFA_ENCRYPTION_KEY;
    delete process.env.MFA_ENCRYPTION_KEY_PREVIOUS;
  });

  it("supports versioned MFA keys, previous-key rotation, and legacy v1 re-encryption", () => {
    const oldKey = "old-mfa-encryption-key-0123456789abcdef0123";
    const newKey = "new-mfa-encryption-key-fedcba98765432109876";
    const secret = mfa.generateTotpSecret();

    process.env.MFA_ENCRYPTION_KEY = oldKey;
    const encOld = mfa.encryptTotpSecret(secret);
    expect(encOld).toMatch(/^v2:[0-9a-f]{8}:/);
    const oldRecovery = mfa.hashRecoveryCode("ABCD-2345");
    expect(oldRecovery).toMatch(/^v2:[0-9a-f]{8}:/);

    // Rotate to newKey while keeping oldKey in PREVIOUS
    process.env.MFA_ENCRYPTION_KEY = newKey;
    process.env.MFA_ENCRYPTION_KEY_PREVIOUS = oldKey;
    expect(mfa.needsMfaReencryption(encOld)).toBe(true);
    expect(mfa.decryptTotpSecret(encOld)).toBe(secret);
    expect(
      mfa.consumeRecoveryCode({ enc: encOld, enabled: true, lastCounter: -1, recoveryHashes: [oldRecovery] }, "ABCD-2345"),
    ).toEqual([]);

    const encNew = mfa.reencryptTotpSecret(encOld);
    expect(mfa.needsMfaReencryption(encNew)).toBe(false);
    expect(mfa.decryptTotpSecret(encNew)).toBe(secret);

    // Legacy v1 decrypts read-only and upgrades cleanly
    const legacyKey = createHash("sha256").update(`mfa-totp:${process.env.SESSION_SECRET}`).digest();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", legacyKey, iv);
    const ct = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    const v1 = `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ct.toString("base64url")}`;
    expect(mfa.decryptTotpSecret(v1)).toBe(secret);
    expect(mfa.reencryptTotpSecret(v1)).toMatch(/^v2:[0-9a-f]{8}:/);
  });

  it("fails closed when MFA record is corrupted and flags staff ADMIN for enrollment", async () => {
    staffAccounts.set("s1", {
      id: "s1",
      email: "admin@example.com",
      name: "Staff Admin",
      role: "ADMIN",
      passwordHash: "hash-v1",
      isActive: true,
    });

    // Without MFA row, staff ADMIN receives mfaEnrollmentRequired: true
    const okLogin = await staffLogin(
      jsonReq("https://alaminn.info/api/auth/login", { email: "admin@example.com", password: "pw" }),
    );
    expect(okLogin.status).toBe(200);
    expect((await okLogin.json()).mfaEnrollmentRequired).toBe(true);

    // Corrupt stored MFA record -> fail closed with 503 (never bypass MFA)
    settings.set("mfa_totp:staff:s1", { value: "{corrupt-json", updatedAt: new Date() });
    await expect(mfa.getMfaRecord("staff", "s1")).rejects.toThrow(mfa.MfaCorruptError);
    const corruptLogin = await staffLogin(
      jsonReq("https://alaminn.info/api/auth/login", { email: "admin@example.com", password: "pw" }),
    );
    expect(corruptLogin.status).toBe(503);
  });

  it("blocks concurrent TOTP replay, recovery code replay, challenge reuse, and password-drift challenges", async () => {
    const secret = mfa.generateTotpSecret();
    const recovery = mfa.generateRecoveryCodes(2);
    staffAccounts.set("s2", {
      id: "s2",
      email: "mfa@example.com",
      name: "MFA User",
      role: "ADMIN",
      passwordHash: "hash-initial",
      isActive: true,
    });
    await mfa.saveMfaRecord("staff", "s2", {
      enc: mfa.encryptTotpSecret(secret),
      enabled: true,
      lastCounter: -1,
      recoveryHashes: recovery.map(mfa.hashRecoveryCode),
    });

    // 1. Concurrent TOTP replay: only one of two identical requests succeeds
    const code = totpAt(secret);
    const ch1 = await mfa.createMfaChallenge("staff", "s2", { passwordHash: "hash-initial" });
    const ch2 = await mfa.createMfaChallenge("staff", "s2", { passwordHash: "hash-initial" });
    const [r1, r2] = await Promise.all([
      mfaVerify(jsonReq("https://alaminn.info/api/auth/mfa/verify", { challenge: ch1, code })),
      mfaVerify(jsonReq("https://alaminn.info/api/auth/mfa/verify", { challenge: ch2, code })),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 401]);

    // 2. Single-use challenge replay blocked even with a valid recovery code
    const replayChallenge = await mfaVerify(
      jsonReq("https://alaminn.info/api/auth/mfa/verify", {
        challenge: r1.status === 200 ? ch1 : ch2,
        code: recovery[0],
      }),
    );
    expect(replayChallenge.status).toBe(401);

    // 3. Concurrent recovery code double-spend: exactly one succeeds
    const rcCh1 = await mfa.createMfaChallenge("staff", "s2", { passwordHash: "hash-initial" });
    const rcCh2 = await mfa.createMfaChallenge("staff", "s2", { passwordHash: "hash-initial" });
    const [rc1, rc2] = await Promise.all([
      mfaVerify(jsonReq("https://alaminn.info/api/auth/mfa/verify", { challenge: rcCh1, code: recovery[0] })),
      mfaVerify(jsonReq("https://alaminn.info/api/auth/mfa/verify", { challenge: rcCh2, code: recovery[0] })),
    ]);
    expect([rc1.status, rc2.status].sort()).toEqual([200, 401]);

    // 4. Password change invalidates an outstanding MFA challenge before consuming state
    const staleCh = await mfa.createMfaChallenge("staff", "s2", { passwordHash: "hash-initial" });
    staffAccounts.set("s2", { ...staffAccounts.get("s2")!, passwordHash: "hash-reset" });
    const staleRes = await mfaVerify(
      jsonReq("https://alaminn.info/api/auth/mfa/verify", { challenge: staleCh, code: recovery[1] }),
    );
    expect(staleRes.status).toBe(401);
  });

  it("protects setup/recovery against unauthenticated overwrite and rate-limits verify/enable by account", async () => {
    const secret = mfa.generateTotpSecret();
    staffAccounts.set("s3", {
      id: "s3",
      email: "owner@example.com",
      name: "Owner",
      role: "ADMIN",
      passwordHash: "hash-3",
      isActive: true,
    });
    mockSessionUser = { accountId: "s3", email: "owner@example.com", role: "ADMIN", sessionId: "sess-keep" };
    await mfa.saveMfaRecord("staff", "s3", {
      enc: mfa.encryptTotpSecret(secret),
      enabled: true,
      lastCounter: -1,
      recoveryHashes: [mfa.hashRecoveryCode("WXYZ-2345")],
    });

    // Setup over enabled MFA without password/TOTP must fail 403 and keep MFA enabled
    const blockedSetup = await mfaSetup(jsonReq("https://alaminn.info/api/auth/mfa/setup", {}));
    expect(blockedSetup.status).toBe(403);
    expect((await mfa.getMfaRecord("staff", "s3"))?.enabled).toBe(true);

    // Recovery rotation without re-auth must fail 403
    const blockedRotate = await mfaRecovery(jsonReq("https://alaminn.info/api/auth/mfa/recovery", {}));
    expect(blockedRotate.status).toBe(403);

    // Disable fails closed if session revocation fails
    mockSessionDeleteThrow = true;
    const failedDisable = await mfaDisable(jsonReq("https://alaminn.info/api/auth/mfa/disable", { password: "pw" }));
    expect(failedDisable.status).toBe(500);
    expect((await mfa.getMfaRecord("staff", "s3"))?.enabled).toBe(true);
    mockSessionDeleteThrow = false;

    // Re-enrollment with password writes to pending without disabling active MFA
    const okSetup = await mfaSetup(jsonReq("https://alaminn.info/api/auth/mfa/setup", { password: "pw" }));
    expect(okSetup.status).toBe(200);
    expect((await mfa.getMfaRecord("staff", "s3"))?.enabled).toBe(true);
    expect(await mfa.getPendingMfaRecord("staff", "s3")).not.toBeNull();

    // Account-level rate limit on /api/auth/mfa/enable
    let hit429 = false;
    for (let i = 0; i < 12; i++) {
      const res = await mfaEnable(
        jsonReq("https://alaminn.info/api/auth/mfa/enable", { code: "000000" }, { ip: `198.51.100.${i + 10}` }),
      );
      if (res.status === 429) hit429 = true;
    }
    expect(hit429).toBe(true);

    // Account-level rate limit on /api/auth/mfa/verify across rotating IPs
    const ch = await mfa.createMfaChallenge("staff", "s3", { passwordHash: "hash-3" });
    let verifyHit429 = false;
    for (let i = 0; i < 12; i++) {
      const res = await mfaVerify(
        jsonReq("https://alaminn.info/api/auth/mfa/verify", { challenge: ch, code: "000000" }, { ip: `192.0.2.${i + 10}` }),
      );
      if (res.status === 429) verifyHit429 = true;
    }
    expect(verifyHit429).toBe(true);
  });

  it("strips host secrets from coding sandbox env and rejects unsafe vitestTarget", () => {
    process.env.DATABASE_URL = "mysql://secret:pass@db/prod";
    process.env.INTEGRATION_ENCRYPTION_KEY = "super-secret-integration-key";
    process.env.SMTP_PASS = "mail-secret";

    const env = buildSandboxEnv("/tmp/mock-wt");
    expect(env.JWT_SECRET).toBeUndefined();
    expect(env.SESSION_SECRET).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.INTEGRATION_ENCRYPTION_KEY).toBeUndefined();
    expect(env.SMTP_PASS).toBeUndefined();
    expect(env.CI).toBe("1");
    expect(env.HOME).toBe("/tmp/mock-wt");

    expect(() =>
      executeIsolatedWorktreeProposal({
        edits: [{ path: "src/foo.ts", newContent: "export const x = 1;" }],
        vitestTarget: "tests/--reporter=json.test.ts",
      }),
    ).toThrow();
  });

  it("blocks unauthenticated and cross-boundary voice/avatar session termination (IDOR)", async () => {
    const privateSession = await createVoiceAvatarSession({
      trustBoundary: "private_owner",
      userId: "owner-user-1",
      requestedMode: "text_only",
      micConsentVerified: true,
    });

    // Public visitor starts own session and receives HttpOnly ownership cookie
    const startRes = await publicRepPost(
      jsonReq("https://alaminn.info/api/v1/public/ai-representative", {
        action: "start_session",
        requestedMode: "text_only",
        micConsentVerified: true,
      }),
    );
    expect(startRes.status).toBe(201);
    const startJson = await startRes.json();
    const pubId = startJson.data.session.sessionId;
    const ownerCookie = (startRes.headers.get("set-cookie") ?? "").split(";")[0];
    expect(ownerCookie).toContain("alo_voice_visitor=");

    // Unauthenticated call without cookie cannot terminate public or private sessions
    const noCookie = await publicRepPost(
      jsonReq("https://alaminn.info/api/v1/public/ai-representative", { action: "end_session", sessionId: pubId }),
    );
    expect((await noCookie.json()).data.ended).toBe(false);

    // Public visitor cookie CANNOT terminate private_owner session
    const crossBoundary = await publicRepPost(
      jsonReq(
        "https://alaminn.info/api/v1/public/ai-representative",
        { action: "end_session", sessionId: privateSession.sessionId },
        { cookie: ownerCookie },
      ),
    );
    expect((await crossBoundary.json()).data.ended).toBe(false);
    expect(voiceSessions.get(privateSession.sessionId)?.status).toBe("active");

    // Foreign visitor cookie cannot terminate owner's public session
    const foreignEnd = await publicRepPost(
      jsonReq(
        "https://alaminn.info/api/v1/public/ai-representative",
        { action: "end_session", sessionId: pubId },
        { cookie: "alo_voice_visitor=foreign_visitor_cookie_value_123456789" },
      ),
    );
    expect((await foreignEnd.json()).data.ended).toBe(false);

    // Owning visitor cookie terminates its own public session
    const okEnd = await publicRepPost(
      jsonReq(
        "https://alaminn.info/api/v1/public/ai-representative",
        { action: "end_session", sessionId: pubId },
        { cookie: ownerCookie },
      ),
    );
    expect((await okEnd.json()).data.ended).toBe(true);
    expect(voiceSessions.get(pubId)?.status).toBe("revoked");

    // Private owner scoped termination works
    expect(
      await terminateVoiceAvatarSession(privateSession.sessionId, {
        trustBoundary: "private_owner",
        userId: "wrong-user",
      }),
    ).toBe(false);
    expect(
      await terminateVoiceAvatarSession(privateSession.sessionId, {
        trustBoundary: "private_owner",
        userId: "owner-user-1",
      }),
    ).toBe(true);
  });

  it("fails closed on emergency stop DB errors and malformed records", async () => {
    expect((await isEmergencyStopActive()).halted).toBe(false);

    settings.set(EMERGENCY_STOP_SETTING_KEY, { value: "{bad-json", updatedAt: new Date() });
    expect((await isEmergencyStopActive()).halted).toBe(true);

    settings.set(EMERGENCY_STOP_SETTING_KEY, { value: JSON.stringify({ halted: "no" }), updatedAt: new Date() });
    expect((await isEmergencyStopActive()).halted).toBe(true);

    settings.set(EMERGENCY_STOP_SETTING_KEY, { value: "", updatedAt: new Date() });
    expect((await isEmergencyStopActive()).halted).toBe(true);

    mockSettingThrow = true;
    expect((await isEmergencyStopActive()).halted).toBe(true);
  });
});
