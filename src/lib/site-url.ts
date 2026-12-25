/**
 * Canonical site URL resolution — single source of truth for every absolute
 * self-referential URL the site emits (sitemap, robots, canonical links,
 * Open Graph, JSON-LD, llms.txt, security.txt, outbound referral targets).
 * ---------------------------------------------------------------------------
 *
 * Production default is `https://alaminn.info`. Staging and preview
 * deployments set `NEXT_PUBLIC_SITE_URL` to their own public origin and every
 * consumer below follows it. Local development without that variable also
 * gets the production origin, because SEO surfaces must always emit absolute,
 * crawlable URLs — never `http://localhost:3000` (transactional email and
 * other user-facing links use `env.siteUrl`, which does fall back to the dev
 * origin; see `src/lib/env.ts`).
 *
 * SECURITY: the canonical URL is configuration, never request data. No
 * consumer of this module may derive it from `Host`, `X-Forwarded-Host`, or
 * any other caller-controlled header — a spoofed Host header must never be
 * able to change canonical links, JSON-LD identifiers, or sitemap entries.
 *
 * This module is safe in client components: it reads only the public
 * `NEXT_PUBLIC_SITE_URL` variable and never touches server-side secrets.
 */

/** The production origin, used when `NEXT_PUBLIC_SITE_URL` is not configured. */
export const DEFAULT_SITE_URL = "https://alaminn.info";

/**
 * Normalize a configured site URL:
 * - trims whitespace and trailing slashes,
 * - drops any query string or fragment (an origin plus optional path only),
 * - keeps the scheme/host casing the URL parser produces (host lowercased),
 * - accepts only absolute `http:` / `https:` URLs with a real hostname.
 *
 * Throws on invalid configuration so a mistyped environment variable fails
 * loudly at startup/build instead of silently emitting broken canonicals.
 */
export function normalizeSiteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("[site-url] NEXT_PUBLIC_SITE_URL must not be empty when set");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`[site-url] NEXT_PUBLIC_SITE_URL is not an absolute URL: ${JSON.stringify(raw)}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(
      `[site-url] NEXT_PUBLIC_SITE_URL must use http: or https: (got ${parsed.protocol})`,
    );
  }
  if (!parsed.hostname) {
    throw new Error("[site-url] NEXT_PUBLIC_SITE_URL has no hostname");
  }
  parsed.search = "";
  parsed.hash = "";
  const path = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${path}`;
}

/**
 * Resolve the canonical site URL at call time so tests and multi-tenant
 * surfaces can pass an explicit override; production reads the environment.
 */
export function resolveSiteUrl(raw?: string | null): string {
  const candidate = (raw ?? process.env.NEXT_PUBLIC_SITE_URL ?? "").trim();
  if (!candidate) return DEFAULT_SITE_URL;
  return normalizeSiteUrl(candidate);
}

/**
 * Join a site-relative path (starting with `/`) onto the canonical origin.
 * Absolute http(s) inputs and other non-relative paths are rejected rather
 * than silently emitting a relative URL where an absolute one is required
 * (OG images, JSON-LD `@id`, sitemap `<loc>`).
 */
export function siteUrlPath(path: string, raw?: string | null): string {
  const base = resolveSiteUrl(raw);
  if (!path.startsWith("/")) {
    throw new Error(`[site-url] siteUrlPath expects a site-relative path starting with "/", got ${JSON.stringify(path)}`);
  }
  return `${base}${path === "/" ? "" : path}`;
}
