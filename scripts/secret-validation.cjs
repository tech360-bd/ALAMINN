/**
 * Shared production secret and placeholder validation helpers.
 *
 * Used by both `server.js` (CommonJS runtime entrypoint) and
 * `scripts/check-env.mjs` (ESM preflight validator). Kept free of external
 * dependencies and intentionally NEVER returns, echoes, or logs raw secret
 * values or credential-bearing URLs.
 */
"use strict";

const crypto = require("node:crypto");

const DEV_FALLBACK_SECRET =
  "dev-fallback-secret-please-set-JWT_SECRET-to-a-32+-byte-random-string";

/**
 * Six distinct production cryptographic secret categories.
 * `JWT_SECRET` and `AUTH_SECRET` are documented aliases for the same admin
 * JWT signing domain (e.g. CI sets `JWT_SECRET=${{ env.AUTH_SECRET }}`), so
 * they share one category and are not flagged as cross-domain reuse.
 */
const SECRET_CATEGORIES = [
  { name: "JWT_SECRET", envNames: ["JWT_SECRET", "AUTH_SECRET"], minBytes: 32 },
  { name: "SESSION_SECRET", envNames: ["SESSION_SECRET"], minBytes: 32 },
  { name: "CRON_SECRET", envNames: ["CRON_SECRET"], minBytes: 32 },
  {
    name: "INTEGRATION_ENCRYPTION_KEY",
    envNames: ["INTEGRATION_ENCRYPTION_KEY"],
    minBytes: 32,
  },
  { name: "MFA_ENCRYPTION_KEY", envNames: ["MFA_ENCRYPTION_KEY"], minBytes: 32 },
  {
    name: "INTERNAL_SERVICE_SECRET",
    envNames: ["INTERNAL_SERVICE_SECRET"],
    minBytes: 32,
  },
];

const EXACT_PLACEHOLDERS = new Set([
  DEV_FALLBACK_SECRET.toLowerCase(),
  "__generate_openssl_rand_hex_32__",
  "<replace_with_openssl_rand_hex_32>",
  "replace-with-openssl-rand-hex-32",
  "__strong_password__",
  "__change_me__",
  "change_me",
  "changeme",
  "replace_me",
  "replaceme",
  "placeholder",
  "secret",
  "password",
  "default",
  "todo",
  "tbd",
  "fixme",
]);

const PLACEHOLDER_PATTERNS = [
  /^__[a-z0-9_-]+__$/i,
  /^<[^<>]+>$/,
  /__generate/i,
  /__replace/i,
  /__change/i,
  /__strong/i,
  /__db_/i,
  /replace[-_]?with/i,
  /change[-_]?me/i,
  /generate[-_]?with/i,
  /openssl[-_ ]rand/i,
  /dev[-_]?fallback[-_]?secret/i,
  /please[-_]?set/i,
  /\bplaceholder\b/i,
  /goes[-_]?here/i,
  /(?:your|example|sample|dummy|fake|default|insert|put|enter)[-_]?(?:(?:super|my|new|own|app|real|random|strong)[-_]?)?(?:secret|key|token|pass|password|auth|jwt|session|cron|mfa)/i,
  /^(?:todo|tbd|fixme|dummy|test|sample|changeme|default|secret|password)[-_:\s0-9]*$/i,
];

const DB_URL_PLACEHOLDER_PATTERNS = [
  /__db_user__/i,
  /__db_password__/i,
  /__db_name__/i,
  /__db_host__/i,
  /__change_me__/i,
  /change[-_]?me/i,
  /<replace[-_]?with/i,
  /replace[-_]?with[-_]/i,
  /__strong_password__/i,
  /\byour[-_]?db[-_]?(?:user|pass|password|name|host)\b/i,
];

function isPlaceholderValue(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (EXACT_PLACEHOLDERS.has(lower)) return true;
  return PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed));
}

function isLowEntropySecret(raw) {
  if (typeof raw !== "string") return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  // Require at least 6 distinct characters and reject short repeating blocks
  // (e.g. "aaaa...", "ababab...", "12341234..."). Any 32-byte value from
  // `openssl rand -hex 32` or `-base64 24` satisfies this overwhelmingly.
  if (new Set(trimmed).size < 6) return true;
  if (/^(.{1,4})\1+$/.test(trimmed)) return true;
  return false;
}

/**
 * Assess a single secret value without ever embedding the secret in the output.
 * @returns {{ ok: boolean, code: "OK"|"MISSING"|"TOO_SHORT"|"PLACEHOLDER"|"LOW_ENTROPY", reason: string }}
 */
function assessSecretStrength(raw, options = {}) {
  const minBytes = options.minBytes ?? 32;
  const checkEntropy = options.checkEntropy ?? true;
  const trimmed = typeof raw === "string" ? raw.trim() : "";

  if (!trimmed) {
    return { ok: false, code: "MISSING", reason: "MISSING (required)" };
  }
  if (isPlaceholderValue(trimmed)) {
    return {
      ok: false,
      code: "PLACEHOLDER",
      reason: "PLACEHOLDER/TEMPLATE value rejected (generate with `openssl rand -hex 32`)",
    };
  }
  if (minBytes > 0 && Buffer.byteLength(trimmed, "utf8") < minBytes) {
    return {
      ok: false,
      code: "TOO_SHORT",
      reason: `TOO SHORT (< ${minBytes} bytes)`,
    };
  }
  if (checkEntropy && minBytes >= 16 && isLowEntropySecret(trimmed)) {
    return {
      ok: false,
      code: "LOW_ENTROPY",
      reason: "WEAK/REPEATED pattern rejected (generate with `openssl rand -hex 32`)",
    };
  }
  return { ok: true, code: "OK", reason: "set" };
}

function hasDatabaseUrlPlaceholder(rawUrl) {
  if (typeof rawUrl !== "string") return false;
  return DB_URL_PLACEHOLDER_PATTERNS.some((re) => re.test(rawUrl));
}

/**
 * Detect identical secret values reused across distinct secret categories.
 * Returns only category names — never raw values or digests.
 * @param {Record<string, string | undefined>} env
 * @param {Array<{ name: string, envNames: string[] }>} [categories]
 * @returns {Array<{ names: string[] }>}
 */
function findSecretReuse(env, categories = SECRET_CATEGORIES) {
  const byDigest = new Map();
  for (const category of categories) {
    let value = "";
    for (const envName of category.envNames) {
      const candidate = env[envName];
      if (typeof candidate === "string" && candidate.trim()) {
        value = candidate.trim();
        break;
      }
    }
    if (!value) continue;
    const digest = crypto.createHash("sha256").update(value, "utf8").digest("hex");
    const list = byDigest.get(digest) || [];
    list.push(category.name);
    byDigest.set(digest, list);
  }
  const collisions = [];
  for (const names of byDigest.values()) {
    if (names.length > 1) collisions.push({ names });
  }
  return collisions;
}

module.exports = {
  DEV_FALLBACK_SECRET,
  SECRET_CATEGORIES,
  isPlaceholderValue,
  isLowEntropySecret,
  assessSecretStrength,
  hasDatabaseUrlPlaceholder,
  findSecretReuse,
};
