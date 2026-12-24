/**
 * Cross-Site Request Forgery (CSRF) protection for cookie-authenticated requests.
 * ---------------------------------------------------------------------------
 * Session cookies are `SameSite=Lax`, which stops the common cross-site form
 * POST in current browsers but is not a complete control: older browsers,
 * embedded webviews and `SameSite`-ignoring clients do not honour it, and a
 * top-level POST after a same-site redirect is still sent. Every state-changing
 * request that carries a session cookie therefore has to prove it came from
 * this origin.
 *
 * A browser cannot be made to send a forged `Sec-Fetch-Site`, `Origin` or
 * `Referer` on a cross-site request, so those headers are the evidence:
 *
 *   1. `Sec-Fetch-Site` present  → must be `same-origin` or `none`.
 *   2. else `Origin` present     → its host must equal this request's host.
 *   3. else `Referer` present    → its host must equal this request's host.
 *   4. else                      → `strict` rejects (no evidence at all);
 *                                  non-strict accepts, for public endpoints
 *                                  that authenticate with a bearer token or
 *                                  an API key rather than a cookie.
 *
 * Requests without a session cookie are never CSRF-vulnerable (nothing is
 * attached automatically), so they are not blocked — API-key and bearer-token
 * clients keep working unchanged.
 */
import { AUTH_COOKIE } from "@/lib/auth/jwt";
import { SESSION_COOKIE } from "@/lib/auth/token";

/** Methods that cannot change state. */
export const SAFE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

/** Cookies that make a request "ambiently authorized". */
export const SESSION_COOKIE_NAMES: readonly string[] = [
  AUTH_COOKIE,
  SESSION_COOKIE,
  "alaminn_session",
  "admin_mfa_challenge",
  "alamin_public_chat",
  "__Host-alamin_public_chat",
];

export type CsrfVerdict =
  | { ok: true; reason: "safe_method" | "no_session_cookie" | "same_origin" | "no_browser_headers" }
  | { ok: false; reason: "cross_site" | "origin_mismatch" | "missing_origin" };

/** True when the `Cookie` header carries one of the session cookies. */
export function requestHasSessionCookie(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    const name = (eq === -1 ? part : part.slice(0, eq)).trim();
    if (SESSION_COOKIE_NAMES.includes(name)) return true;
  }
  return false;
}

const VALID_HOST = /^(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::\d{1,5})?$/i;

function addHost(target: Set<string>, value: string | null | undefined): void {
  if (!value) return;
  for (const host of value.split(",")) {
    const trimmed = host.trim().toLowerCase();
    if (trimmed && VALID_HOST.test(trimmed)) target.add(trimmed);
  }
}

/**
 * Take only the leftmost forwarded host: a trusted reverse proxy sets the
 * original client-facing host first, while later comma-separated values may
 * be attacker-supplied. Accepting the whole chain would allow CSRF bypass.
 */
function addFirstHost(target: Set<string>, value: string | null | undefined): void {
  if (!value) return;
  addHost(target, value.split(",")[0]);
}

/** True only when the operator explicitly declared a trusted reverse proxy. */
export function trustProxyEnabled(): boolean {
  const raw = process.env.TRUST_PROXY?.trim().toLowerCase();
  return raw === "true" || raw === "1";
}

/**
 * Hosts this request may legitimately originate from: the Host header, the
 * proxy-supplied X-Forwarded-Host (ONLY when `TRUST_PROXY=true`, since an
 * untrusted client can forge this header and bypass the CSRF check), the
 * request URL itself, and the configured public site URL (useful when TLS is
 * terminated in front of the app).
 */
export function allowedRequestHosts(
  headers: Headers,
  requestUrl?: URL,
  options: { trustProxy?: boolean } = {},
): string[] {
  const hosts = new Set<string>();
  addHost(hosts, headers.get("host"));
  if (options.trustProxy ?? trustProxyEnabled()) {
    addFirstHost(hosts, headers.get("x-forwarded-host"));
  }
  if (requestUrl) addHost(hosts, requestUrl.host);
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  if (site) {
    try {
      addHost(hosts, new URL(site).host);
    } catch {
      // A malformed site URL simply contributes no host.
    }
  }
  return [...hosts];
}

function httpHost(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.host.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Decide whether the browser-supplied headers prove a same-origin request.
 * `strict` rejects requests that carry no evidence at all.
 */
export function verifySameOrigin(
  headers: Headers,
  options: { requestUrl?: URL; strict?: boolean; trustProxy?: boolean } = {},
): CsrfVerdict {
  const fetchSite = headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite) {
    return fetchSite === "same-origin" || fetchSite === "none"
      ? { ok: true, reason: "same_origin" }
      : { ok: false, reason: "cross_site" };
  }

  const hosts = allowedRequestHosts(headers, options.requestUrl, { trustProxy: options.trustProxy });
  for (const header of ["origin", "referer"] as const) {
    const value = headers.get(header);
    if (!value) continue;
    const host = httpHost(value);
    return host && hosts.includes(host) ? { ok: true, reason: "same_origin" } : { ok: false, reason: "origin_mismatch" };
  }

  return options.strict ? { ok: false, reason: "missing_origin" } : { ok: true, reason: "no_browser_headers" };
}

/**
 * The proxy-level decision: unsafe method + session cookie + same-origin
 * evidence. Everything else is allowed through.
 */
export function checkCsrf(request: { method: string; headers: Headers; url: string }): CsrfVerdict {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return { ok: true, reason: "safe_method" };
  if (!requestHasSessionCookie(request.headers.get("cookie"))) return { ok: true, reason: "no_session_cookie" };
  let requestUrl: URL | undefined;
  try {
    requestUrl = new URL(request.url);
  } catch {
    requestUrl = undefined;
  }
  return verifySameOrigin(request.headers, { requestUrl, strict: true });
}
