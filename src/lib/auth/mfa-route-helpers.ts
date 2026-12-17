import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { BoundedRateLimitMap } from "@/lib/auth/rate-limit";
import { clientIp, rateLimitKey } from "@/lib/auth/ratelimit";
import {
  consumeCriticalRateLimit,
  isDistributedRateLimitEnabled,
} from "@/lib/security/rate-limit-distributed";

export const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

export function mfaOk(data: unknown, message = "OK") {
  return NextResponse.json(
    { success: true, message, data, meta: {}, errors: [] },
    { headers: NO_STORE_HEADERS },
  );
}

export function mfaFail(message: string, errors: string[], status = 400) {
  return NextResponse.json(
    { success: false, message, error: message, data: null, meta: {}, errors },
    { status, headers: NO_STORE_HEADERS },
  );
}

export function auditIpHash(req: NextRequest): string {
  return createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 16);
}

export function clientRateLimitDigest(req: NextRequest): string {
  return createHash("sha256").update(rateLimitKey(req)).digest("hex").slice(0, 16);
}

/**
 * Shared local + distributed MFA rate-limit/lockout gate.
 * Always keys by `(scope, userId, clientDigest)` AND `(scope, acct, userId)` —
 * NEVER by a per-login `challengeId` — so starting a fresh login cannot reset
 * lockout counters, and rotating IPs cannot bypass the per-account ceiling.
 */
export async function checkMfaAttemptGate(params: {
  store: BoundedRateLimitMap;
  scope: string;
  userId: string;
  req: NextRequest;
  pairLimit: number;
  accountLimit: number;
  windowMs: number;
  unavailableMessage: string;
}): Promise<
  | { allowed: true; pairKey: string; acctKey: string }
  | { allowed: false; response: NextResponse }
> {
  const { store, scope, userId, req, pairLimit, accountLimit, windowMs, unavailableMessage } =
    params;
  const pairKey = `${scope}:${userId}:${clientRateLimitDigest(req)}`;
  const acctKey = `${scope}:acct:${userId}`;
  const now = Date.now();

  for (const key of [pairKey, acctKey]) {
    const entry = store.get(key);
    if (entry?.locked && typeof entry.lockUntil === "number" && now < entry.lockUntil) {
      const minsLeft = Math.max(1, Math.ceil((entry.lockUntil - now) / 60_000));
      return {
        allowed: false,
        response: mfaFail(
          `Too many attempts. Try again in ${minsLeft} minute(s).`,
          ["rate_limited_locked"],
          429,
        ),
      };
    }
  }

  if (isDistributedRateLimitEnabled()) {
    const [pairRes, acctRes] = await Promise.all([
      consumeCriticalRateLimit({ key: pairKey, limit: pairLimit, windowMs }),
      consumeCriticalRateLimit({ key: acctKey, limit: accountLimit, windowMs }),
    ]);
    const blocked = !pairRes.allowed ? pairRes : !acctRes.allowed ? acctRes : null;
    if (blocked) {
      return {
        allowed: false,
        response: mfaFail(
          blocked.degraded
            ? unavailableMessage
            : `Too many attempts. Try again in ${blocked.retryAfterSec}s.`,
          [blocked.degraded ? "rate_limit_backend_unavailable" : "rate_limited"],
          blocked.degraded ? 503 : 429,
        ),
      };
    }
  }

  return { allowed: true, pairKey, acctKey };
}

export function recordMfaFailure(params: {
  store: BoundedRateLimitMap;
  pairKey: string;
  acctKey: string;
  pairMax: number;
  acctMax: number;
  windowMs: number;
  lockMs: number;
}): number {
  const now = Date.now();
  const bump = (key: string, max: number) => {
    const prev = params.store.get(key);
    const cur =
      prev && now < prev.reset
        ? prev
        : { count: 0, reset: now + params.windowMs, locked: false, lockUntil: 0 };
    cur.count += 1;
    if (cur.count >= max) {
      cur.locked = true;
      cur.lockUntil = now + params.lockMs;
    }
    params.store.set(key, cur);
    return cur.count;
  };
  const pairCount = bump(params.pairKey, params.pairMax);
  bump(params.acctKey, params.acctMax);
  return pairCount;
}
