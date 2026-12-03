/**
 * Small in-process TTL caches for the public UCI read endpoints.
 *
 * `/api/uci/stats` and the directory's country list are rendered on public
 * pages and were recomputed from full table reads on every request. The
 * caches keep the computation (a single-flight promise, so a burst of
 * requests shares one pass over the data) and the result for a short window.
 *
 * These are per-process caches: with several application instances each one
 * computes its own copy once per window, which is the intended trade-off
 * (no shared store, no staleness beyond the TTL).
 */

export type TtlCache<T> = {
  /** Return the cached value, or load and cache it. Concurrent callers share one load. */
  get(key: string, ttlMs: number, load: () => Promise<T>): Promise<T>;
  /** Drop everything (tests, and after writes that must be visible immediately). */
  clear(): void;
  /** Number of entries currently held (tests). */
  size(): number;
};

type Entry<T> = { value?: T; expiresAt: number; inflight?: Promise<T> };

export function createTtlCache<T>(maxEntries = 64): TtlCache<T> {
  const entries = new Map<string, Entry<T>>();
  return {
    async get(key, ttlMs, load) {
      const now = Date.now();
      const existing = entries.get(key);
      if (existing?.inflight) return existing.inflight;
      if (existing && existing.expiresAt > now && existing.value !== undefined) return existing.value;

      const inflight = load().then(
        (value) => {
          const entry = entries.get(key);
          if (entry?.inflight === inflight) {
            entries.delete(key);
            entries.set(key, { value, expiresAt: Date.now() + ttlMs });
            while (entries.size > maxEntries) {
              const oldest = entries.keys().next().done ? null : entries.keys().next().value;
              if (oldest === null || oldest === undefined) break;
              entries.delete(oldest);
            }
          }
          return value;
        },
        (error) => {
          // A failed load must not be cached, and must not poison other waiters.
          const entry = entries.get(key);
          if (entry?.inflight === inflight) entries.delete(key);
          throw error;
        },
      );
      entries.set(key, { expiresAt: now + ttlMs, inflight });
      return inflight;
    },
    clear() {
      entries.clear();
    },
    size() {
      return entries.size;
    },
  };
}

/** Command-centre counters (`/api/uci/stats`). */
export const uciStatsCache = createTtlCache<unknown>(4);
/** Distinct countries offered by the institution directory. */
export const uciCountriesCache = createTtlCache<string[]>(4);

export const UCI_STATS_TTL_MS = 60_000;
export const UCI_COUNTRIES_TTL_MS = 5 * 60_000;

export function resetUciCaches(): void {
  uciStatsCache.clear();
  uciCountriesCache.clear();
}
