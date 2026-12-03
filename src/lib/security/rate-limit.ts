/**
 * Rate limiting — one bounded implementation for the whole application.
 * ---------------------------------------------------------------
 * Every limiter in the codebase is a fixed-window counter keyed by client
 * (IP, IP+email, session, …). They used to exist in five variants: two
 * bounded ones under `lib/auth`, one in `admin-api-server`, one pair of
 * unbounded copies for Higher Study / English Learning, and eleven
 * route-local `Map`s that grew without limit (a spoofed or simply varied
 * key set could exhaust heap memory).
 *
 * This module provides:
 *   - `BoundedMap<T>`: a map with expired-entry pruning and oldest-first
 *     eviction, so memory is bounded no matter how keys are chosen.
 *   - `FixedWindowLimiter`: the fixed-window counter built on it.
 *
 * Process-local by design. With more than one application instance each
 * keeps its own counters, so the effective limit is `limit × instances`;
 * a shared store (Redis) would be required for global enforcement. The
 * public API limiters are a deterrent against scripted abuse and a
 * cost cap, not a hard quota.
 */

export class BoundedMap<T> {
  private readonly map = new Map<string, T>();
  private ops = 0;

  /**
   * @param maxEntries  hard cap on live keys
   * @param isExpired   whether a value is dead at `now` (ms)
   * @param pruneEvery  prune expired entries every N operations
   */
  constructor(
    private readonly maxEntries: number,
    private readonly isExpired: (value: T, now: number) => boolean,
    private readonly pruneEvery = 100,
  ) {}

  get(key: string): T | undefined {
    this.maybePrune();
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    if (this.isExpired(value, Date.now())) {
      this.map.delete(key);
      return undefined;
    }
    return value;
  }

  /** Read without pruning or expiry side effects (tests, diagnostics). */
  peek(key: string): T | undefined {
    return this.map.get(key);
  }

  set(key: string, value: T): void {
    this.maybePrune();
    if (!this.map.has(key) && this.map.size >= this.maxEntries) this.evictOldest();
    this.map.set(key, value);
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  size(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  pruneExpired(now = Date.now()): number {
    let removed = 0;
    for (const [key, value] of this.map) {
      if (this.isExpired(value, now)) {
        this.map.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  private maybePrune(): void {
    this.ops += 1;
    if (this.ops % this.pruneEvery === 0) this.pruneExpired();
  }

  private evictOldest(): void {
    // Map preserves insertion order; drop the oldest tenth in one pass.
    const target = Math.max(1, Math.floor(this.maxEntries * 0.1));
    let removed = 0;
    for (const key of this.map.keys()) {
      this.map.delete(key);
      removed += 1;
      if (removed >= target) break;
    }
  }
}

export type RateLimitResult = {
  /** False once the caller has used up the window. */
  allowed: boolean;
  /** Requests still available in this window (never negative). */
  remaining: number;
  /** Epoch milliseconds at which the window ends. */
  resetAt: number;
  /** Whole seconds until the window ends (0 when allowed). */
  retryAfterSec: number;
};

type Bucket = { count: number; resetAt: number };

export type FixedWindowLimiterOptions = {
  /** Requests allowed per window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /** Maximum distinct keys held at once (default 5000). */
  maxKeys?: number;
};

export class FixedWindowLimiter {
  private readonly store: BoundedMap<Bucket>;

  constructor(private readonly options: FixedWindowLimiterOptions) {
    this.store = new BoundedMap<Bucket>(options.maxKeys ?? 5000, (bucket, now) => bucket.resetAt <= now);
  }

  get limit(): number {
    return this.options.limit;
  }

  get windowMs(): number {
    return this.options.windowMs;
  }

  /**
   * Count one request for `key` and report whether it is allowed.
   * The first `limit` requests in a window are allowed; the next ones are
   * refused until the window ends.
   */
  consume(key: string): RateLimitResult {
    const now = Date.now();
    let bucket = this.store.get(key);
    if (bucket) {
      bucket.count += 1;
    } else {
      bucket = { count: 1, resetAt: now + this.options.windowMs };
      this.store.set(key, bucket);
    }
    const allowed = bucket.count <= this.options.limit;
    return {
      allowed,
      remaining: Math.max(0, this.options.limit - bucket.count),
      resetAt: bucket.resetAt,
      retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  /** Forget every key (tests). */
  reset(): void {
    this.store.clear();
  }

  /** Number of live keys (tests, diagnostics). */
  size(): number {
    return this.store.size();
  }
}

/** Convenience factory. */
export function createRateLimiter(options: FixedWindowLimiterOptions): FixedWindowLimiter {
  return new FixedWindowLimiter(options);
}

/**
 * Shared fixed-window store for callers that choose the limit and window per
 * call (the auth endpoints, the admin API limiter). One bounded store, so
 * the key space cannot grow without limit.
 */
const sharedBuckets = new BoundedMap<Bucket>(10_000, (bucket, now) => bucket.resetAt <= now);

export function hitSharedWindow(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  let bucket = sharedBuckets.get(key);
  if (bucket) {
    bucket.count += 1;
  } else {
    bucket = { count: 1, resetAt: now + windowMs };
    sharedBuckets.set(key, bucket);
  }
  const allowed = bucket.count <= limit;
  return {
    allowed,
    remaining: Math.max(0, limit - bucket.count),
    resetAt: bucket.resetAt,
    retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

/** Forget the shared store (tests). */
export function resetSharedWindow(): void {
  sharedBuckets.clear();
}

/** Live keys in the shared store (tests, diagnostics). */
export function sharedWindowSize(): number {
  return sharedBuckets.size();
}
