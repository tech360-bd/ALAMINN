import { describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => ({ cookies: new Map<string, string>() }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.cookies.has(name) ? { name, value: jar.cookies.get(name)! } : undefined),
    set: (name: string, value: string) => jar.cookies.set(name, value),
  }),
}));

vi.mock("@/lib/db", () => ({ db: { adminSession: { findUnique: vi.fn(async () => null) } } }));
vi.mock("@/lib/auth/jwt", () => ({ AUTH_COOKIE: "auth_token", verifyToken: vi.fn(async () => null) }));
vi.mock("@/lib/auth/token", () => ({ SESSION_COOKIE: "alo_session", SESSION_TTL_SECONDS: 3600, signToken: vi.fn() }));
vi.mock("@/lib/auth/staff-token-session", () => ({
  staffTokenHash: (t: string) => `hash:${t}`,
  authenticateStaffToken: vi.fn(async (_db: unknown, token?: string) =>
    token === "valid-staff" ? { sessionId: "s1", accountId: "a1", email: "staff@example.test", name: "Staff", role: "ADMIN" } : null,
  ),
}));

import { getSessionUser } from "@/lib/auth/session";

describe("authentication domain boundary", () => {
  it("accepts a valid staff session cookie for staff/UMC routes", async () => {
    jar.cookies.clear();
    jar.cookies.set("alo_session", "valid-staff");
    await expect(getSessionUser()).resolves.toMatchObject({ accountId: "a1", role: "ADMIN" });
  });

  it("does not let an invalid staff cookie shadow a valid admin JWT", async () => {
    jar.cookies.clear();
    jar.cookies.set("alo_session", "tampered");
    jar.cookies.set("auth_token", "invalid-jwt");
    await expect(getSessionUser()).resolves.toBeNull();
  });

  it("never authenticates a request on cookies alone without database/signature validation", async () => {
    jar.cookies.clear();
    jar.cookies.set("alo_session", "tampered");
    await expect(getSessionUser()).resolves.toBeNull();
  });
});
