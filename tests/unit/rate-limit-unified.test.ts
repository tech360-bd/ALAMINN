/**
 * Rate limiting — unit tests for the shared bounded implementation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BoundedMap,
  FixedWindowLimiter,
  createRateLimiter,
  hitSharedWindow,
  resetSharedWindow,
  sharedWindowSize,
} from "@/lib/security/rate-limit";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import { clientIp, rateLimit, rateLimitKey } from "@/lib/auth/ratelimit";
import { checkAdminRateLimit } from "@/lib/admin-api-server";
import { rateLimit as higherStudyRateLimit, __resetRateLimiterForTests } from "@/lib/higher-study/rate-limit";
import { rateLimit as englishRateLimit } from "@/lib/english-learning/rate-limit";

afterEach(() => {
  vi.useRealTimers();
  resetSharedWindow();
});

describe("BoundedMap", () => {
  it("returns undefined for missing and expired entries", () => {
    const map = new BoundedMap<{ expiresAt: number }>(10, (v, now) => v.expiresAt <= now, 1);
    map.set("a", { expiresAt: Date.now() + 1000 });
    expect(map.get("a")).toBeDefined();
    map.set("b", { expiresAt: Date.now() - 1 });
    expect(map.get("b")).toBeUndefined();
    expect(map.size()).toBe(1);
  });

  it("never exceeds its capacity", () => {
    const map = new BoundedMap<{ expiresAt: number }>(100, (v, now) => v.expiresAt <= now, 1_000_000);
    for (let i = 0; i < 10_000; i++) map.set(`key-${i}`, { expiresAt: Date.now() + 60_000 });
    expect(map.size()).toBeLessThanOrEqual(100);
    // The most recent keys survive.
    expect(map.get("key-9999")).toBeDefined();
  });

  it("prunes expired entries on demand", () => {
    const map = new BoundedMap<{ expiresAt: number }>(10, (v, now) => v.expiresAt <= now, 1_000_000);
    map.set("live", { expiresAt: Date.now() + 60_000 });
    map.set("dead", { expiresAt: Date.now() - 1 });
    expect(map.pruneExpired()).toBe(1);
    expect(map.size()).toBe(1);
  });
});

describe("FixedWindowLimiter", () => {
  it("allows exactly `limit` requests per window", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 });
    expect([1, 2, 3].map(() => limiter.consume("k").allowed)).toEqual([true, true, true]);
    const fourth = limiter.consume("k");
    expect(fourth.allowed).toBe(false);
    expect(fourth.remaining).toBe(0);
    expect(fourth.retryAfterSec).toBeGreaterThan(0);
    expect(fourth.retryAfterSec).toBeLessThanOrEqual(60);
  });

  it("reports the remaining allowance and reset time", () => {
    const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
    const first = limiter.consume("k");
    expect(first.remaining).toBe(9);
    expect(first.resetAt).toBeGreaterThan(Date.now());
    expect(first.retryAfterSec).toBe(0);
  });

  it("keys are independent", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    expect(limiter.consume("a").allowed).toBe(true);
    expect(limiter.consume("b").allowed).toBe(true);
    expect(limiter.consume("a").allowed).toBe(false);
  });

  it("starts a new window after the old one expires", () => {
    vi.useFakeTimers();
    const limiter = createRateLimiter({ limit: 1, windowMs: 1_000 });
    expect(limiter.consume("k").allowed).toBe(true);
    expect(limiter.consume("k").allowed).toBe(false);
    vi.advanceTimersByTime(1_001);
    expect(limiter.consume("k").allowed).toBe(true);
  });

  it("bounds its key space", () => {
    const limiter = new FixedWindowLimiter({ limit: 100, windowMs: 60_000, maxKeys: 50 });
    for (let i = 0; i < 5_000; i++) limiter.consume(`ip-${i}`);
    expect(limiter.size()).toBeLessThanOrEqual(50);
  });
});

describe("shared window (auth, admin, Higher Study, English Learning)", () => {
  it("rateLimit() honours the per-call limit and window", () => {
    expect(rateLimit({ key: "login:a", limit: 2, windowMs: 60_000 }).ok).toBe(true);
    expect(rateLimit({ key: "login:a", limit: 2, windowMs: 60_000 }).ok).toBe(true);
    const third = rateLimit({ key: "login:a", limit: 2, windowMs: 60_000 });
    expect(third.ok).toBe(false);
    expect(third.retryAfterSec).toBeGreaterThan(0);
  });

  it("checkAdminRateLimit() shares the bounded store", () => {
    expect(checkAdminRateLimit("admin:1", 2).allowed).toBe(true);
    expect(checkAdminRateLimit("admin:1", 2).allowed).toBe(true);
    expect(checkAdminRateLimit("admin:1", 2).allowed).toBe(false);
    expect(sharedWindowSize()).toBeGreaterThan(0);
  });

  it("the domain limiters return true once the allowance is exceeded", () => {
    expect(higherStudyRateLimit("hs:1", 2)).toBe(false);
    expect(higherStudyRateLimit("hs:1", 2)).toBe(false);
    expect(higherStudyRateLimit("hs:1", 2)).toBe(true);
    expect(englishRateLimit("el:1", 1)).toBe(false);
    expect(englishRateLimit("el:1", 1)).toBe(true);
    __resetRateLimiterForTests();
    expect(higherStudyRateLimit("hs:1", 2)).toBe(false);
  });

  it("is bounded for arbitrary keys", () => {
    for (let i = 0; i < 20_000; i++) hitSharedWindow(`spoofed-${i}`, 10, 60_000);
    expect(sharedWindowSize()).toBeLessThanOrEqual(10_000);
  });
});

describe("BoundedRateLimitMap (login / reset attempt state)", () => {
  it("keeps the existing contract", () => {
    const map = new BoundedRateLimitMap(3, 1_000_000);
    expect(map.get("missing")).toBeUndefined();
    map.set("a", { count: 1, reset: Date.now() + 60_000 });
    expect(map.get("a")?.count).toBe(1);
    map.set("a", { count: 2, reset: Date.now() + 60_000 });
    expect(map.get("a")?.count).toBe(2);
    map.delete("a");
    expect(map.get("a")).toBeUndefined();
  });

  it("expires entries and evicts oldest when full", () => {
    const map = new BoundedRateLimitMap(10, 1_000_000);
    map.set("dead", { count: 1, reset: Date.now() - 1 });
    expect(map.get("dead")).toBeUndefined();
    for (let i = 0; i < 100; i++) map.set(`k${i}`, { count: 1, reset: Date.now() + 60_000 });
    expect(map.size()).toBeLessThanOrEqual(10);
  });

  it("keeps a locked entry until the lock ends", () => {
    const map = new BoundedRateLimitMap(10, 1_000_000);
    const now = Date.now();
    map.set("locked", { count: 5, reset: now - 1, locked: true, lockUntil: now + 60_000 });
    expect(map.get("locked")).toBeDefined();
    expect(map.pruneExpired(now)).toBe(0);
    expect(map.pruneExpired(now + 60_001)).toBe(1);
  });
});

describe("client identity", () => {
  const prevTrust = process.env.TRUST_PROXY;
  beforeEach(() => { process.env.TRUST_PROXY = "true"; });
  afterEach(() => {
    if (prevTrust === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevTrust;
  });
  const req = (headers: Record<string, string>) => new NextRequest("https://alaminn.info/api/v1/inquiries", { headers });

  it("clientIp() returns the proxy-supplied address", () => {
    expect(clientIp(req({ "x-real-ip": "203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientIp(req({ "x-real-ip": "not-an-ip" }))).toBe("unknown");
    expect(clientIp(req({}))).toBe("unknown");
  });

  it("rateLimitKey() uses the address when the proxy supplies one", () => {
    expect(rateLimitKey(req({ "x-real-ip": "203.0.113.7", "user-agent": "curl/8" }))).toBe("203.0.113.7");
  });

  it("rateLimitKey() separates header-less clients instead of one shared bucket", () => {
    const a = rateLimitKey(req({ "user-agent": "Mozilla/5.0 (Windows)", "accept-language": "en" }));
    const b = rateLimitKey(req({ "user-agent": "Mozilla/5.0 (Macintosh)", "accept-language": "bn" }));
    const c = rateLimitKey(req({}));
    expect(a).toMatch(/^unknown:[0-9a-f]{24}$/);
    expect(new Set([a, b, c]).size).toBe(3);
    expect(rateLimitKey(req({ "user-agent": "Mozilla/5.0 (Windows)", "accept-language": "en" }))).toBe(a);
  });

  it("never leaks the raw fingerprint material", () => {
    const key = rateLimitKey(req({ "user-agent": "secret-agent-string", "accept-language": "en" }));
    expect(key).not.toContain("secret-agent-string");
  });
});
