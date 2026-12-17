/**
 * Optional shared rate-limit backend (Redis/Valkey-compatible via `ioredis`).
 *
 * Default: in-memory fixed-window counters (single-instance safe, bounded).
 * When `RATE_LIMIT_REDIS_URL` or `REDIS_URL` is configured, executes an atomic
 * Lua fixed-window script over pooled `ioredis` connections supporting:
 *   - TCP (`redis://`) and TLS (`rediss://`)
 *   - Username/password ACL `AUTH` and `SELECT <db>`
 *   - IPv4 and bracketed/unbracketed IPv6 hosts
 *   - RFC 6066-compliant TLS SNI (never sends an IP literal as `servername`)
 *   - True fixed window (`PEXPIRE` set only on `current == 1` or missing TTL)
 *   - Safe, bounded failure handling (no `Unhandled 'error'` crashes)
 *
 * Fail mode: when Redis is configured but unreachable or rejects AUTH/EVAL,
 * `consumeCriticalRateLimit` fails closed (`allowed: false, degraded: true`).
 */
import { isIP } from "node:net";
import Redis, { type RedisOptions } from "ioredis";
import { hitSharedWindow } from "./rate-limit";

export type DistributedRateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
};

/**
 * Atomic fixed-window counter. Sets PEXPIRE only when the window key is first
 * created (or lacks an expiry after a crash), so repeated requests within the
 * window never push the expiration out into a sliding infinite lockout.
 */
const FIXED_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  pttl = tonumber(ARGV[1])
end
return {current, pttl}
`.trim();

const DEFAULT_TIMEOUT_MS = 1500;
type RateLimitRedisClient = Redis & {
  fixedWindowLimit(key: string, windowMs: string): Promise<unknown>;
};

const clientPool = new Map<string, RateLimitRedisClient>();

export function parseRedisOptions(urlString: string, timeoutMs = DEFAULT_TIMEOUT_MS): RedisOptions {
  const url = new URL(urlString);
  if (url.protocol !== "redis:" && url.protocol !== "rediss:") {
    throw new Error("Unsupported Redis protocol; expected redis:// or rediss://");
  }
  const useTls = url.protocol === "rediss:";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const port = url.port ? Number.parseInt(url.port, 10) : 6379;
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid Redis host or port");
  }
  const username = url.username ? decodeURIComponent(url.username) : undefined;
  const password = url.password ? decodeURIComponent(url.password) : undefined;
  let db = 0;
  if (url.pathname && url.pathname !== "/") {
    const rawDb = url.pathname.slice(1);
    if (!/^\d+$/.test(rawDb)) {
      throw new Error("Invalid Redis database index");
    }
    db = Number.parseInt(rawDb, 10);
  }
  const ipFamily = isIP(host);
  const options: RedisOptions = {
    host,
    port,
    db,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
    ...(ipFamily === 4 || ipFamily === 6 ? { family: ipFamily } : {}),
    connectTimeout: timeoutMs,
    commandTimeout: timeoutMs,
    lazyConnect: true,
    enableReadyCheck: false,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
    reconnectOnError: () => false,
    autoResubscribe: false,
    autoResendUnfulfilledCommands: false,
  };
  if (useTls) {
    // RFC 6066 forbids IP address literals in TLS SNI `server_name`.
    options.tls =
      ipFamily === 0
        ? { rejectUnauthorized: true, servername: host }
        : { rejectUnauthorized: true };
  }
  return options;
}

function getOrCreateClient(urlString: string): RateLimitRedisClient {
  const existing = clientPool.get(urlString);
  if (existing && existing.status !== "end") {
    return existing;
  }
  const options = parseRedisOptions(urlString);
  const client = new Redis(options) as RateLimitRedisClient;
  // Register via defineCommand so ioredis caches the script with EVALSHA
  // (automatic NOSCRIPT fallback to EVAL) instead of resending Lua source.
  client.defineCommand("fixedWindowLimit", {
    numberOfKeys: 1,
    lua: FIXED_WINDOW_LUA,
  });
  // Prevent Node.js from crashing on unhandled 'error' events during outages.
  client.on("error", () => {});
  client.on("end", () => {
    if (clientPool.get(urlString) === client) {
      clientPool.delete(urlString);
    }
  });
  clientPool.set(urlString, client);
  return client;
}

/** Close all pooled Redis rate-limit clients (call on shutdown or in tests). */
export async function closeRateLimitRedisClients(): Promise<void> {
  const entries = Array.from(clientPool.values());
  clientPool.clear();
  await Promise.all(
    entries.map(async (client) => {
      try {
        client.disconnect(false);
      } catch {
        // ignore disconnect errors during teardown
      }
    }),
  );
}

export function getRedisUrl(): string | null {
  const raw = process.env.RATE_LIMIT_REDIS_URL?.trim() || process.env.REDIS_URL?.trim() || "";
  if (!raw) return null;
  if (!/^rediss?:\/\//i.test(raw)) return null;
  return raw;
}

export function isDistributedRateLimitEnabled(): boolean {
  return getRedisUrl() !== null;
}

export async function consumeDistributedWindow(
  key: string,
  limit: number,
  windowMs: number,
): Promise<DistributedRateLimitResult> {
  const redisUrl = getRedisUrl();
  if (!redisUrl) throw new Error("REDIS_URL is not configured");
  if (!Number.isFinite(limit) || limit < 1) throw new Error("Invalid rate-limit threshold");
  if (!Number.isFinite(windowMs) || windowMs < 1) throw new Error("Invalid rate-limit window");

  const now = Date.now();
  const windowId = Math.floor(now / windowMs);
  const redisKey = `rl:${key}:${windowId}`;
  const client = getOrCreateClient(redisUrl);

  try {
    if (client.status === "wait" || client.status === "close") {
      await client.connect();
    }
    const raw = await client.fixedWindowLimit(redisKey, String(Math.ceil(windowMs)));
    if (!Array.isArray(raw) || raw.length < 2) {
      throw new Error("Invalid Redis rate-limit response");
    }
    const count = typeof raw[0] === "number" ? raw[0] : Number.parseInt(String(raw[0]), 10);
    const pttl = typeof raw[1] === "number" ? raw[1] : Number.parseInt(String(raw[1]), 10);
    if (!Number.isFinite(count) || count < 1) {
      throw new Error("Invalid Redis rate-limit count");
    }
    const effectiveTtl = Number.isFinite(pttl) && pttl > 0 ? pttl : windowMs;
    const resetAt = now + effectiveTtl;
    const allowed = count <= limit;
    return {
      allowed,
      remaining: Math.max(0, limit - count),
      resetAt,
      retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((resetAt - now) / 1000)),
    };
  } catch (err) {
    // Drop broken socket so subsequent calls establish a clean connection.
    if (clientPool.get(redisUrl) === client) {
      clientPool.delete(redisUrl);
    }
    try {
      client.disconnect(false);
    } catch {
      // ignore
    }
    throw err;
  }
}

export function parseRedisOptionsForTest(urlString: string, timeoutMs?: number): RedisOptions {
  return parseRedisOptions(urlString, timeoutMs);
}

/**
 * Critical-endpoint rate limit wrapper.
 * - Redis configured: use distributed counter; on Redis failure FAIL CLOSED.
 * - Redis not configured: use in-memory fixed window (single-instance safe).
 */
export async function consumeCriticalRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
  memoryFallback?: () => DistributedRateLimitResult;
}): Promise<DistributedRateLimitResult & { backend: "redis" | "memory"; degraded?: boolean }> {
  if (isDistributedRateLimitEnabled()) {
    try {
      const result = await consumeDistributedWindow(params.key, params.limit, params.windowMs);
      return { ...result, backend: "redis" };
    } catch {
      return {
        allowed: false,
        remaining: 0,
        resetAt: Date.now() + 30_000,
        retryAfterSec: 30,
        backend: "redis",
        degraded: true,
      };
    }
  }
  const fallback = params.memoryFallback
    ? params.memoryFallback()
    : (() => {
        const r = hitSharedWindow(params.key, params.limit, params.windowMs);
        return {
          allowed: r.allowed,
          remaining: r.remaining,
          resetAt: r.resetAt,
          retryAfterSec: r.retryAfterSec,
        };
      })();
  return { ...fallback, backend: "memory" };
}
