import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/auth";
import {
  PASSWORD_MAX_BYTES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateAdminPassword,
  validatePassword,
} from "@/lib/auth/password-policy";

describe("unified password policy", () => {
  it("is the same policy for staff and executive entry points", () => {
    expect(validateAdminPassword).toBe(validatePassword);
  });

  it("requires a password", () => {
    expect(validatePassword("")?.code).toBe("password_required");
    expect(validatePassword(undefined)?.code).toBe("password_required");
    expect(validatePassword(12345)?.code).toBe("password_required");
  });

  it("enforces the shared minimum length", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(10);
    expect(validatePassword("short")?.code).toBe("password_too_short");
    expect(validatePassword("a".repeat(PASSWORD_MIN_LENGTH - 1))?.code).toBe("password_too_short");
    expect(validatePassword("a".repeat(PASSWORD_MIN_LENGTH))).toBeNull();
  });

  it("counts code points, not UTF-16 units", () => {
    // 10 astral characters = 20 UTF-16 units but 10 code points.
    expect(validatePassword("🔐".repeat(PASSWORD_MIN_LENGTH))).toBeNull();
  });

  it("enforces the maximum length and byte cap", () => {
    expect(validatePassword("a".repeat(PASSWORD_MAX_LENGTH))).toBeNull();
    expect(validatePassword("a".repeat(PASSWORD_MAX_LENGTH + 1))?.code).toBe("password_too_long");
    // 4-byte characters: 128 code points is exactly the 512-byte cap.
    expect(PASSWORD_MAX_BYTES).toBe(512);
    expect(validatePassword("🔐".repeat(PASSWORD_MAX_LENGTH))).toBeNull();
    expect(validatePassword("🔐".repeat(PASSWORD_MAX_LENGTH + 1))?.code).toBe("password_too_long");
  });

  it("rejects whitespace-only passwords", () => {
    expect(validatePassword(" ".repeat(20))?.code).toBe("password_too_simple");
  });

  it("accepts a valid password", () => {
    expect(validatePassword("a-good-password")).toBeNull();
  });
});

describe("password hashing is asynchronous and non-blocking", () => {
  it("hashes and verifies without blocking the event loop", async () => {
    const stored = await hashPassword("existing-password");
    // The event loop must keep turning while scrypt runs on the thread pool.
    let ticks = 0;
    const timer = setInterval(() => { ticks += 1; }, 1);
    const ok = await verifyPassword("existing-password", stored);
    clearInterval(timer);
    expect(ok).toBe(true);
    expect(ticks).toBeGreaterThan(0);
  });

  it("still verifies a legacy bcrypt hash so existing accounts can sign in", async () => {
    const { hashSync } = await import("bcryptjs");
    const legacy = hashSync("legacy-account-password", 12);
    expect(await verifyPassword("legacy-account-password", legacy)).toBe(true);
    expect(await verifyPassword("wrong", legacy)).toBe(false);
  });
});
