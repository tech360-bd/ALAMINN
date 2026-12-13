/**
 * Optional shared rate-limit backend (Redis/Valkey-compatible).
 *
 * Default: in-memory fixed-window counters (single-instance safe, bounded).
 * When REDIS_URL is configured, uses atomic INCR + PEXPIRE via a minimal RESP
 * client over TCP (no extra dependency). This keeps single-instance deploys
 * functional without Redis while allowing shared enforcement when deployed
 * behind multiple app instances.
 *
 * Fail mode: if REDIS_URL is configured but Redis is unreachable, callers get
 * an explicit error so critical auth endpoints can fail closed; callers may
 * choose to fall back to memory for non-critical limits.
 */
import net from "node:net";
import { hitSharedWindow } from "./rate-limit";

export type DistributedRateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
};

type RespValue = string | number | null | RespValue[] | Error;

function encodeResp(args: string[]): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const buf = Buffer.from(String(arg));
    out += `$${buf.length}\r\n${buf.toString("binary")}\r\n`;
  }
  return out;
}

function parseResp(buffer: Buffer): { value: RespValue; rest: Buffer } | null {
  if (buffer.length === 0) return null;
  const prefix = String.fromCharCode(buffer[0]);
  const lineEnd = buffer.indexOf("\r\n");
  if (lineEnd === -1) return null;
  const line = buffer.subarray(1, lineEnd).toString("utf8");
  const rest = buffer.subarray(lineEnd + 2);
  if (prefix === "+") return { value: line, rest };
  if (prefix === "-") return { value: new Error(line), rest };
  if (prefix === ":") return { value: Number.parseInt(line, 10), rest };
  if (prefix === "$") {
    const len = Number.parseInt(line, 10);
    if (len === -1) return { value: null, rest };
    if (rest.length < len + 2) return null;
    return { value: rest.subarray(0, len).toString("utf8"), rest: rest.subarray(len + 2) };
  }
  if (prefix === "*") {
    const count = Number.parseInt(line, 10);
    if (count === -1) return { value: null, rest };
    const arr: RespValue[] = [];
    let cur = rest;
    for (let i = 0; i < count; i++) {
      const parsed = parseResp(cur);
      if (!parsed) return null;
      arr.push(parsed.value);
      cur = parsed.rest;
    }
    return { value: arr, rest: cur };
  }
  return null;
}

// sendRespCommand removed: use sendRespCommands for correct multi-reply handling.

async function sendRespCommands(urlString: string, commands: string[][], timeoutMs = 1500): Promise<RespValue[]> {
  const url = new URL(urlString);
  const host = url.hostname;
  const port = url.port ? Number(url.port) : 6379;
  const username = url.username ? decodeURIComponent(url.username) : "";
  const password = url.password ? decodeURIComponent(url.password) : "";
  const db = url.pathname && url.pathname !== "/" ? Number(url.pathname.slice(1)) : 0;
  const all: string[][] = [];
  if (password) all.push(username ? ["AUTH", username, password] : ["AUTH", password]);
  if (Number.isFinite(db) && db > 0) all.push(["SELECT", String(db)]);
  all.push(...commands);

  return await new Promise<RespValue[]>((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let buf: Buffer = Buffer.alloc(0);
    let settled = false;
    const done = (err?: Error, value?: RespValue[]) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      if (err) reject(err);
      else resolve(value as RespValue[]);
    };
    socket.setTimeout(timeoutMs);
    socket.on("timeout", () => done(new Error("Redis timeout")));
    socket.on("error", (err) => done(err));
    socket.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      const values: RespValue[] = [];
      let cur: Buffer = buf;
      while (cur.length > 0) {
        const parsed = parseResp(cur);
        if (!parsed) return;
        values.push(parsed.value);
        cur = parsed.rest;
      }
      if (values.length >= all.length) done(undefined, values.slice(all.length - commands.length));
    });
    socket.on("connect", () => {
      socket.write(all.map(encodeResp).join(""), "binary");
    });
  });
}

export function getRedisUrl(): string | null {
  const raw = process.env.REDIS_URL?.trim() || process.env.RATE_LIMIT_REDIS_URL?.trim() || "";
  if (!raw) return null;
  if (!/^rediss?:\/\//i.test(raw)) return null;
  return raw;
}

export function isDistributedRateLimitEnabled(): boolean {
  return getRedisUrl() !== null;
}

/**
 * Fixed-window counter in Redis. Atomicity: INCR + PEXPIRE are separate commands
 * but acceptable for rate limiting (a crash between them may leave a key without
 * expiry; we set expiry on every increment as a safeguard). For stronger
 * atomicity, replace with a Lua script/EVAL during rollout.
 */
export async function consumeDistributedWindow(
  key: string,
  limit: number,
  windowMs: number,
): Promise<DistributedRateLimitResult> {
  const redisUrl = getRedisUrl();
  if (!redisUrl) throw new Error("REDIS_URL is not configured");
  const now = Date.now();
  const redisKey = `rl:${key}:${Math.floor(now / windowMs)}`;
  const replies = await sendRespCommands(redisUrl, [
    ["INCR", redisKey],
    ["PTTL", redisKey],
    ["PEXPIRE", redisKey, String(windowMs)],
  ]);
  const countRaw = replies[0];
  if (countRaw instanceof Error) throw countRaw;
  const count = typeof countRaw === "number" ? countRaw : Number.parseInt(String(countRaw), 10);
  if (!Number.isFinite(count)) throw new Error("Invalid Redis rate-limit response");
  const pttlRaw = replies[1];
  const pttl = typeof pttlRaw === "number" ? pttlRaw : Number.parseInt(String(pttlRaw ?? "0"), 10);
  const resetAt = now + (Number.isFinite(pttl) && pttl > 0 ? pttl : windowMs);
  const allowed = count <= limit;
  return {
    allowed,
    remaining: Math.max(0, limit - count),
    resetAt,
    retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((resetAt - now) / 1000)),
  };
}

export function parseRespForTest(buffer: Buffer) { return parseResp(buffer); }
export function encodeRespForTest(args: string[]) { return encodeResp(args); }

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
      // Fail closed for critical auth limits when distributed limiter is configured but unavailable.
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
        return { allowed: r.allowed, remaining: r.remaining, resetAt: r.resetAt, retryAfterSec: r.retryAfterSec };
      })();
  return { ...fallback, backend: "memory" };
}
