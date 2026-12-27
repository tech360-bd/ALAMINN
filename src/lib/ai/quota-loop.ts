/**
 * Free-provider quota loop.
 *
 * Each upstream provider can carry one or more quota rules, for example
 * "60 requests per minute" or "2,000,000 tokens per week". The router asks this
 * module whether a provider still has budget in its current window. A provider
 * whose window is exhausted is skipped, so the loop moves to the next provider.
 * When the window resets, the provider becomes eligible again and the loop
 * returns to it in its normal order.
 *
 * Quota numbers are owner-supplied configuration. This module never invents a
 * provider's limit. A provider without rules is not limited here, and only the
 * upstream 429 circuit breaker applies.
 *
 * All windows are UTC: minute, day (00:00), week (Monday 00:00), month (1st, 00:00).
 */

export type QuotaWindow = "minute" | "day" | "week" | "month";
export type QuotaUnit = "requests" | "tokens";

export interface QuotaRule {
  providerId: string;
  window: QuotaWindow;
  unit: QuotaUnit;
  limit: number;
}

export interface QuotaUsage {
  requests: number;
  tokens?: number;
}

/** Storage for counters. Implementations must be persistent in production. */
export interface QuotaLedger {
  read(key: string): Promise<number>;
  add(key: string, delta: number): Promise<number>;
}

export interface QuotaBlock {
  window: QuotaWindow;
  unit: QuotaUnit;
  limit: number;
  used: number;
  reopensAt: number;
}

export interface QuotaDecision {
  providerId: string;
  available: boolean;
  blockedBy?: QuotaBlock;
}

/** Start of the current window, as a stable string key. */
export function periodKey(window: QuotaWindow, now: Date): string {
  const y = now.getUTCFullYear();
  const mo = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  switch (window) {
    case "minute":
      return `${y}-${mo}-${d}T${String(now.getUTCHours()).padStart(2, "0")}:${String(now.getUTCMinutes()).padStart(2, "0")}`;
    case "day":
      return `${y}-${mo}-${d}`;
    case "week":
      return `week-${mondayOf(now).toISOString().slice(0, 10)}`;
    case "month":
      return `${y}-${mo}`;
  }
}

/** Epoch ms at which the window containing `now` ends and the next one begins. */
export function periodResetAt(window: QuotaWindow, now: Date): number {
  switch (window) {
    case "minute":
      return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours(), now.getUTCMinutes() + 1);
    case "day":
      return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    case "week":
      return mondayOf(now).getTime() + 7 * 24 * 3600 * 1000;
    case "month":
      return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  }
}

function mondayOf(now: Date): Date {
  const daysSinceMonday = (now.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysSinceMonday));
}

export function ledgerKey(rule: QuotaRule, now: Date): string {
  return `ai.quota.${rule.providerId}.${rule.window}.${rule.unit}.${periodKey(rule.window, now)}`;
}

/** The amount a single call consumes for a rule's unit. */
export function consumption(rule: QuotaRule, usage: QuotaUsage): number {
  if (rule.unit === "requests") return 1;
  return Math.max(0, Math.floor(usage.tokens ?? 0));
}

/**
 * Checks every rule for a provider. The provider is available only if all of its
 * windows still have budget. Token rules need a known token count; a call whose
 * token count is unknown is counted only against request rules.
 */
export async function evaluateProviderQuota(
  providerId: string,
  rules: QuotaRule[],
  ledger: QuotaLedger,
  now: Date = new Date(),
): Promise<QuotaDecision> {
  for (const rule of rules.filter((r) => r.providerId === providerId)) {
    const used = await ledger.read(ledgerKey(rule, now));
    if (used >= rule.limit) {
      return {
        providerId,
        available: false,
        blockedBy: {
          window: rule.window,
          unit: rule.unit,
          limit: rule.limit,
          used,
          reopensAt: periodResetAt(rule.window, now),
        },
      };
    }
  }
  return { providerId, available: true };
}

/** Records one completed call against every rule for the provider. */
export async function recordProviderUsage(
  providerId: string,
  rules: QuotaRule[],
  ledger: QuotaLedger,
  usage: QuotaUsage,
  now: Date = new Date(),
): Promise<void> {
  for (const rule of rules.filter((r) => r.providerId === providerId)) {
    const delta = consumption(rule, usage);
    if (delta > 0) await ledger.add(ledgerKey(rule, now), delta);
  }
}

/**
 * Applies the fallback order to quota decisions. Returns the providers that are
 * eligible now, in order. If none are eligible, it reports when the earliest
 * window reopens, so the caller can say so instead of looping.
 */
export function orderFallbackLoop(
  order: string[],
  decisions: Map<string, QuotaDecision>,
): { eligible: string[]; skipped: QuotaDecision[]; nextReopenAt: number | null } {
  const eligible: string[] = [];
  const skipped: QuotaDecision[] = [];
  let nextReopenAt: number | null = null;
  for (const id of order) {
    const d = decisions.get(id);
    if (!d || d.available) {
      eligible.push(id);
      continue;
    }
    skipped.push(d);
    const at = d.blockedBy?.reopensAt ?? null;
    if (at !== null && (nextReopenAt === null || at < nextReopenAt)) nextReopenAt = at;
  }
  return { eligible, skipped, nextReopenAt };
}

/** Validates owner-supplied rules. Invalid entries are reported, not silently used. */
export function parseQuotaRules(input: unknown): { rules: QuotaRule[]; errors: string[] } {
  const rules: QuotaRule[] = [];
  const errors: string[] = [];
  if (!Array.isArray(input)) return { rules, errors: ["quota rules must be an array"] };
  const windows: QuotaWindow[] = ["minute", "day", "week", "month"];
  const units: QuotaUnit[] = ["requests", "tokens"];
  input.forEach((raw, i) => {
    const r = raw as Partial<QuotaRule> | null;
    if (!r || typeof r !== "object") return errors.push(`rule ${i}: not an object`);
    if (typeof r.providerId !== "string" || !/^[a-z0-9-]{1,40}$/.test(r.providerId)) return errors.push(`rule ${i}: invalid providerId`);
    if (!windows.includes(r.window as QuotaWindow)) return errors.push(`rule ${i}: invalid window`);
    if (!units.includes(r.unit as QuotaUnit)) return errors.push(`rule ${i}: invalid unit`);
    if (typeof r.limit !== "number" || !Number.isSafeInteger(r.limit) || r.limit <= 0) return errors.push(`rule ${i}: limit must be a positive integer`);
    rules.push({ providerId: r.providerId, window: r.window as QuotaWindow, unit: r.unit as QuotaUnit, limit: r.limit });
  });
  return { rules, errors };
}

/** In-process ledger, for tests and single-process development only. */
export class MemoryQuotaLedger implements QuotaLedger {
  private readonly counts = new Map<string, number>();
  async read(key: string): Promise<number> {
    return this.counts.get(key) ?? 0;
  }
  async add(key: string, delta: number): Promise<number> {
    const next = (this.counts.get(key) ?? 0) + delta;
    this.counts.set(key, next);
    return next;
  }
}
