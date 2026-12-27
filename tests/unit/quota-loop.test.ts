import { describe, expect, it } from "vitest";
import {
  evaluateProviderQuota,
  MemoryQuotaLedger,
  orderFallbackLoop,
  parseQuotaRules,
  periodKey,
  periodResetAt,
  recordProviderUsage,
  type QuotaDecision,
} from "@/lib/ai/quota-loop";

const at = (iso: string) => new Date(iso);

describe("quota windows (UTC)", () => {
  it("day, month and minute keys roll at the UTC boundary", () => {
    expect(periodKey("day", at("2026-12-27T23:59:59Z"))).toBe("2026-12-27");
    expect(periodKey("day", at("2026-12-28T00:00:00Z"))).toBe("2026-12-28");
    expect(periodKey("month", at("2026-12-31T23:59Z"))).toBe("2026-12");
    expect(periodKey("minute", at("2026-12-27T10:05:59Z"))).toBe("2026-12-27T10:05");
  });

  it("week starts on Monday, including the Sunday before it", () => {
    // 2026-12-27 is a Sunday. Its week began Monday 2026-12-21.
    expect(periodKey("week", at("2026-12-27T12:00Z"))).toBe("week-2026-12-21");
    expect(periodKey("week", at("2026-12-28T00:00Z"))).toBe("week-2026-12-28");
    expect(periodResetAt("week", at("2026-12-27T12:00Z"))).toBe(Date.UTC(2026, 11, 28));
  });

  it("reset times point at the next window start", () => {
    expect(periodResetAt("day", at("2026-12-27T10:00Z"))).toBe(Date.UTC(2026, 11, 28));
    expect(periodResetAt("month", at("2026-12-31T10:00Z"))).toBe(Date.UTC(2027, 0, 1));
    expect(periodResetAt("minute", at("2026-12-27T10:05:30Z"))).toBe(Date.UTC(2026, 11, 27, 10, 6));
  });
});

describe("evaluateProviderQuota / recordProviderUsage", () => {
  const rules = [{ providerId: "groq", window: "day" as const, unit: "requests" as const, limit: 2 }];

  it("blocks once the requests limit is reached and reports the reopen time", async () => {
    const ledger = new MemoryQuotaLedger();
    const now = at("2026-12-27T10:00Z");
    expect((await evaluateProviderQuota("groq", rules, ledger, now)).available).toBe(true);
    await recordProviderUsage("groq", rules, ledger, { requests: 1 }, now);
    await recordProviderUsage("groq", rules, ledger, { requests: 1 }, now);
    const d = await evaluateProviderQuota("groq", rules, ledger, now);
    expect(d.available).toBe(false);
    expect(d.blockedBy).toMatchObject({ window: "day", unit: "requests", limit: 2, used: 2, reopensAt: Date.UTC(2026, 11, 28) });
  });

  it("reopens automatically in the next window", async () => {
    const ledger = new MemoryQuotaLedger();
    await recordProviderUsage("groq", rules, ledger, { requests: 1 }, at("2026-12-27T10:00Z"));
    await recordProviderUsage("groq", rules, ledger, { requests: 1 }, at("2026-12-27T11:00Z"));
    expect((await evaluateProviderQuota("groq", rules, ledger, at("2026-12-27T23:00Z"))).available).toBe(false);
    expect((await evaluateProviderQuota("groq", rules, ledger, at("2026-12-28T00:00Z"))).available).toBe(true);
  });

  it("token rules count tokens and ignore calls with no token count", async () => {
    const tokenRules = [{ providerId: "cerebras", window: "week" as const, unit: "tokens" as const, limit: 1000 }];
    const ledger = new MemoryQuotaLedger();
    const now = at("2026-12-27T10:00Z");
    await recordProviderUsage("cerebras", tokenRules, ledger, { requests: 1 }, now);
    expect((await evaluateProviderQuota("cerebras", tokenRules, ledger, now)).available).toBe(true);
    await recordProviderUsage("cerebras", tokenRules, ledger, { requests: 1, tokens: 1000 }, now);
    expect((await evaluateProviderQuota("cerebras", tokenRules, ledger, now)).available).toBe(false);
  });

  it("a provider without rules is always available", async () => {
    expect((await evaluateProviderQuota("ollama", rules, new MemoryQuotaLedger())).available).toBe(true);
  });

  it("a provider with several windows is blocked by any one of them", async () => {
    const multi = [
      { providerId: "x", window: "minute" as const, unit: "requests" as const, limit: 5 },
      { providerId: "x", window: "month" as const, unit: "requests" as const, limit: 1 },
    ];
    const ledger = new MemoryQuotaLedger();
    const now = at("2026-12-27T10:00Z");
    await recordProviderUsage("x", multi, ledger, { requests: 1 }, now);
    const d = await evaluateProviderQuota("x", multi, ledger, now);
    expect(d.blockedBy?.window).toBe("month");
  });
});

describe("orderFallbackLoop", () => {
  const decision = (providerId: string, available: boolean, reopensAt = 0): QuotaDecision =>
    available ? { providerId, available } : { providerId, available, blockedBy: { window: "day", unit: "requests", limit: 1, used: 1, reopensAt } };

  it("skips exhausted providers and keeps the configured order", () => {
    const d = new Map([["groq", decision("groq", false, 500)], ["cerebras", decision("cerebras", true)]]);
    const r = orderFallbackLoop(["groq", "cerebras", "ollama"], d);
    expect(r.eligible).toEqual(["cerebras", "ollama"]);
    expect(r.nextReopenAt).toBe(500);
  });

  it("reports the earliest reopen time when every provider is exhausted", () => {
    const d = new Map([["a", decision("a", false, 900)], ["b", decision("b", false, 300)]]);
    const r = orderFallbackLoop(["a", "b"], d);
    expect(r.eligible).toEqual([]);
    expect(r.nextReopenAt).toBe(300);
  });
});

describe("parseQuotaRules", () => {
  it("accepts valid rules", () => {
    const r = parseQuotaRules([{ providerId: "groq", window: "day", unit: "requests", limit: 1000 }]);
    expect(r.errors).toEqual([]);
    expect(r.rules).toHaveLength(1);
  });

  it("rejects bad windows, units, limits and ids", () => {
    const r = parseQuotaRules([
      { providerId: "groq", window: "year", unit: "requests", limit: 1 },
      { providerId: "groq", window: "day", unit: "dollars", limit: 1 },
      { providerId: "groq", window: "day", unit: "requests", limit: 0 },
      { providerId: "Bad Id!", window: "day", unit: "requests", limit: 1 },
      { providerId: "groq", window: "day", unit: "requests", limit: 1.5 },
    ]);
    expect(r.rules).toHaveLength(0);
    expect(r.errors).toHaveLength(5);
  });

  it("rejects a non-array root", () => {
    expect(parseQuotaRules({}).errors).toHaveLength(1);
  });
});
