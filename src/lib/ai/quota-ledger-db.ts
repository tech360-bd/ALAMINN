import { db } from "@/lib/db";
import type { QuotaLedger } from "@/lib/ai/quota-loop";

/**
 * Persistent quota ledger on the existing `Setting` table (key/value, unique key).
 * Writes are read-modify-write. Under heavy concurrency a small number of
 * increments can be lost. The upstream 429 breaker remains the safety net.
 * No schema change is required.
 */
export const settingQuotaLedger: QuotaLedger = {
  async read(key) {
    const row = await db.setting.findUnique({ where: { key } });
    const n = Number(row?.value ?? 0);
    return Number.isFinite(n) ? n : 0;
  },
  async add(key, delta) {
    const current = await settingQuotaLedger.read(key);
    const next = current + delta;
    await db.setting.upsert({
      where: { key },
      create: { key, value: String(next) },
      update: { value: String(next) },
    });
    return next;
  },
};

import { evaluateProviderQuota, parseQuotaRules, recordProviderUsage, type QuotaDecision, type QuotaRule, type QuotaUsage } from "@/lib/ai/quota-loop";

/**
 * Owner-supplied rules, JSON array in ALAMIN_FREE_QUOTA_RULES, for example:
 * [{"providerId":"groq","window":"day","unit":"requests","limit":1000}]
 * Values must come from the provider's current published terms. No default
 * limits are shipped, because providers change them without notice.
 */
export function loadQuotaRulesFromEnv(): QuotaRule[] {
  const raw = process.env.ALAMIN_FREE_QUOTA_RULES;
  if (!raw) return [];
  try {
    const { rules, errors } = parseQuotaRules(JSON.parse(raw));
    if (errors.length) console.warn(`[quota] ignored invalid rules: ${errors.join("; ")}`);
    return rules;
  } catch {
    console.warn("[quota] ALAMIN_FREE_QUOTA_RULES is not valid JSON; no quota rules applied");
    return [];
  }
}

/**
 * Gate used by the router before calling a provider. A ledger failure does not
 * stop routing (fail-open). The upstream 429 breaker is still in effect.
 */
export async function quotaGate(providerId: string, now: Date = new Date()): Promise<QuotaDecision> {
  const rules = loadQuotaRulesFromEnv();
  if (!rules.some((r) => r.providerId === providerId)) return { providerId, available: true };
  try {
    return await evaluateProviderQuota(providerId, rules, settingQuotaLedger, now);
  } catch (err) {
    console.warn(`[quota] ledger read failed for ${providerId}; allowing call (${err instanceof Error ? err.name : "error"})`);
    return { providerId, available: true };
  }
}

/** Records a completed upstream call against the provider's rules. */
export async function quotaRecord(providerId: string, usage: QuotaUsage, now: Date = new Date()): Promise<void> {
  const rules = loadQuotaRulesFromEnv();
  if (!rules.some((r) => r.providerId === providerId)) return;
  try {
    await recordProviderUsage(providerId, rules, settingQuotaLedger, usage, now);
  } catch (err) {
    console.warn(`[quota] ledger write failed for ${providerId} (${err instanceof Error ? err.name : "error"})`);
  }
}
