/**
 * Single source of truth for authentication signing secrets.
 * Kept dependency-free so both the Node.js app and `src/proxy.ts` resolve
 * the exact same keys across the two authentication domains:
 *
 *   1. Command Center (`User` / `auth_token` JWT):
 *      Resolved via `resolveAuthSecret()` — prefers `JWT_SECRET`, then
 *      `AUTH_SECRET`. Requires >= 32 bytes in production (throws on
 *      missing/short secret). Falls back to `DEV_FALLBACK_SECRET` only in
 *      non-production when neither env var is set.
 *
 *   2. ALO Education Staff & UCI/UMC (`StaffAccount` / `alo_session` HMAC):
 *      Resolved via `resolveStaffSecret()` — in production, requires a
 *      dedicated `SESSION_SECRET` of >= 32 bytes (returns `null` to fail
 *      closed; NEVER falls back to `JWT_SECRET` or `AUTH_SECRET`, preserving
 *      cryptographic domain separation and matching `server.js`).
 *      In non-production, accepts `SESSION_SECRET || JWT_SECRET || AUTH_SECRET`
 *      (>= 16 bytes when explicitly set), falling back to `DEV_FALLBACK_SECRET`.
 */
export const DEV_FALLBACK_SECRET =
  "dev-fallback-secret-please-set-JWT_SECRET-to-a-32+-byte-random-string";

const PLACEHOLDER_SECRET_PATTERNS = [
  /^__[a-z0-9_-]+__$/i,
  /^<[^<>]+>$/,
  /__generate/i,
  /__replace/i,
  /__change/i,
  /replace[-_]?with/i,
  /change[-_]?me/i,
  /generate[-_]?with/i,
  /openssl[-_ ]rand/i,
  /dev[-_]?fallback[-_]?secret/i,
  /please[-_]?set/i,
  /\bplaceholder\b/i,
  /goes[-_]?here/i,
  /(?:your|example|sample|dummy|fake|default|insert|put|enter)[-_]?(?:(?:super|my|new|own|app|real|random|strong)[-_]?)?(?:secret|key|token|pass|password|auth|jwt|session|cron|mfa)/i,
];

/**
 * Returns true if `raw` matches the built-in development fallback or a known
 * `.env*.example` placeholder/template string. Kept dependency-free for use in
 * both Next.js runtime code and `src/proxy.ts`.
 */
export function isPlaceholderOrDevSecret(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed === DEV_FALLBACK_SECRET) return true;
  return PLACEHOLDER_SECRET_PATTERNS.some((re) => re.test(trimmed));
}

export function resolveAuthSecret(): string {
  const secret = (process.env.JWT_SECRET || process.env.AUTH_SECRET || "").trim();
  if (process.env.NODE_ENV === "production") {
    if (Buffer.byteLength(secret, "utf8") < 32) {
      throw new Error("A production JWT signing secret of at least 32 bytes is required");
    }
    if (isPlaceholderOrDevSecret(secret)) {
      throw new Error("A production JWT signing secret must not use a placeholder or dev fallback value");
    }
  }
  return secret || DEV_FALLBACK_SECRET;
}

/** Staff session signing secret for proxy, route handlers, and UMC services. */
export function resolveStaffSecret(): string | null {
  if (process.env.NODE_ENV === "production") {
    const dedicated = (process.env.SESSION_SECRET || "").trim();
    if (!dedicated || Buffer.byteLength(dedicated, "utf8") < 32 || isPlaceholderOrDevSecret(dedicated)) {
      return null;
    }
    return dedicated;
  }
  const secret = process.env.SESSION_SECRET || process.env.JWT_SECRET || process.env.AUTH_SECRET;
  if (secret !== undefined && secret !== "") {
    return Buffer.byteLength(secret) >= 16 ? secret : null;
  }
  return DEV_FALLBACK_SECRET;
}
