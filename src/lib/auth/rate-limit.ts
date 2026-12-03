/**
 * Bounded in-memory rate-limit store for auth endpoints.
 * ------------------------------------------------------
 * Process-local by design: suitable for single-instance deployments and as
 * defense-in-depth. Multi-instance deployments should use a shared store
 * (Redis/DB) for global enforcement; this implementation documents that limit.
 *
 * Guarantees:
 * - Expired entries are pruned opportunistically and by max-size eviction.
 * - Map size is bounded to prevent unbounded memory growth.
 */
export type RateLimitEntry = {
  count: number;
  reset: number;
  locked?: boolean;
  lockUntil?: number;
};

import { BoundedMap } from "@/lib/security/rate-limit";

/**
 * Bounded map of login / reset attempt state.
 *
 * The store and its eviction policy come from @/lib/security/rate-limit; this
 * class only adds the entry shape (window `reset` plus optional lockout).
 */
export class BoundedRateLimitMap {
  private readonly map: BoundedMap<RateLimitEntry>;

  constructor(
    private readonly maxEntries = 5000,
    pruneEvery = 100,
  ) {
    this.map = new BoundedMap<RateLimitEntry>(
      maxEntries,
      (entry, now) => entry.reset <= now && (!entry.lockUntil || entry.lockUntil <= now),
      pruneEvery,
    );
  }

  get(key: string): RateLimitEntry | undefined {
    return this.map.get(key);
  }

  set(key: string, value: RateLimitEntry): void {
    this.map.set(key, value);
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  size(): number {
    return this.map.size();
  }

  pruneExpired(now = Date.now()): number {
    return this.map.pruneExpired(now);
  }
}
