/**
 * Next.js proxy (formerly middleware) — request ID + security headers (pass-through).
 * ------------------------------------------------------------------
 * Next.js 16 renamed the `middleware.ts` convention to `proxy.ts`.
 * The export is now `proxy` instead of `middleware`, but the API is
 * identical (NextRequest in, NextResponse out, pass-through).
 *
 * Responsibilities:
 *
 *   1. Assign a request ID to every incoming request. If the client
 *      sent an `X-Request-Id` header, honour it; otherwise generate one.
 *      The ID is forwarded to route handlers via the request headers and
 *      also surfaced on the response so clients can correlate.
 *
 *   2. Add security headers to every matched response:
 *        X-Content-Type-Options:  nosniff
 *        X-Frame-Options:         DENY
 *        Referrer-Policy:         strict-origin-when-cross-origin
 *        Permissions-Policy:      camera/geo disabled; same-origin microphone allowed
 *        Content-Security-Policy: strict default-src 'self'
 *        Strict-Transport-Security (production only — would break dev)
 *
 *   3. Increment the in-process request counter used by /api/health/deep
 *      for the `runtime.requestCount` metric.
 *
 * Authentication gate (Rule 1c):
 *   /admin, /admin/* and /api/v1/admin/* require a valid JWT in the
 *   httpOnly `auth_token` cookie. Unauthenticated page requests are
 *   redirected to /admin/login; unauthenticated API requests get a
 *   JSON 401. Every other path is public at the proxy layer (the route
 *   handler still enforces any additional auth it needs).
 *
 * CSRF gate:
 *   Any state-changing request (not GET/HEAD/OPTIONS) that carries a session
 *   cookie must prove it is same-origin via Sec-Fetch-Site, Origin or Referer
 *   (see @/lib/security/csrf). This covers every cookie-authenticated mutation
 *   in one place instead of per route. Requests without a session cookie
 *   (API keys, bearer tokens, webhooks) are unaffected.
 *
 * Project routes (narrow gate):
 *   /projects/<slug> answers a real HTTP 404 when the project is missing,
 *   unpublished or private. The page itself can only show its own not-found
 *   view, which leaves the status at 200: the root loading boundary streams
 *   the page shell before the page runs. This gate rewrites such a request
 *   to an address that has no route, which the router answers with the
 *   not-found page and status 404. Every other path is untouched.
 *
 * Everything else is PASS-THROUGH: header injection + counter increment.
 *
 * Matched paths: all routes EXCEPT static assets and Next.js internals
 * (see `config.matcher` below). This guarantees security headers are
 * applied to every page and API response.
 *
 * Runtime: `nodejs` (not Edge) so we can use `node:crypto` and share
 * module-level state (the request counter) with route handlers.
 */
import { NextResponse, type NextRequest } from "next/server";
import {
  generateRequestId,
  incrementRequestCount,
} from "@/lib/request-context";
import { SESSION_COOKIE } from "@/lib/auth/token";
import { getSessionFromRequest } from "@/lib/auth";
import { authenticateStaffToken } from "@/lib/auth/staff-token-session";
import { db } from "@/lib/db";
import { rolesForPath } from "@/lib/auth/rbac";
import { normalizeProxyIpHeaders } from "@/lib/auth/ratelimit";
import { checkCsrf } from "@/lib/security/csrf";
import { generateNonce } from "@/lib/security/nonce";
import {
  isPublicProject,
  sessionMayPreviewProjects,
  PROJECT_PREVIEW_PARAM,
} from "@/lib/projects/visibility";

/**
 * ALO Education staff dashboards + UCI/UMC APIs — coarse edge role gate.
 * Verifies the HMAC-signed staff session cookie (Web Crypto) and enforces
 * the per-path role matrix from @/lib/auth/rbac. Fine-grained permissions
 * are re-checked inside every API route against the database. The admin
 * CRM area (/admin/*) is NOT gated here — it uses its own session system
 * (src/lib/auth.ts) enforced per route.
 */
async function staffGate(req: NextRequest): Promise<NextResponse | null> {
  const { pathname, search } = req.nextUrl;
  const roles = rolesForPath(pathname);
  if (!roles) return null;

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  let payload = token ? await authenticateStaffToken(db, token).catch(() => null) : null;
  if (!payload) {
    const adminSession = await getSessionFromRequest(req);
    if (adminSession) {
      const mapped =
        adminSession.role === "SUPER_ADMIN" || adminSession.role === "OWNER"
          ? "ADMIN"
          : adminSession.role === "CONTENT_MANAGER" ||
              adminSession.role === "PROJECT_MANAGER" ||
              adminSession.role === "PARTNERSHIP_MANAGER"
            ? "EDITOR"
            : adminSession.role === "CRM_MANAGER" ||
                adminSession.role === "EXECUTIVE_ASSISTANT" ||
                adminSession.role === "MARKETING_MANAGER" ||
                adminSession.role === "AI_REVIEWER"
              ? "AGENT"
              : adminSession.role === "SECURITY_AUDITOR" || adminSession.role === "VIEWER"
                ? "VIEWER"
                : null;
      if (mapped) {
        payload = {
          sessionId: "admin-bridge",
          accountId: adminSession.userId,
          email: adminSession.email,
          name: adminSession.name,
          role: mapped,
        };
      }
    }
  }
  const isApi = pathname.startsWith("/api/");

  if (!payload) {
    if (isApi) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    const login = new URL("/login", req.url);
    login.searchParams.set("next", pathname + search);
    return NextResponse.redirect(login);
  }

  if (!roles.includes(payload.role as never)) {
    if (isApi) {
      return NextResponse.json({ error: "Forbidden for your role" }, { status: 403 });
    }
    return NextResponse.redirect(new URL("/dashboard?denied=" + encodeURIComponent(pathname), req.url));
  }

  return null;
}

/** Admin pages/APIs that do not require a session. */
const PUBLIC_ADMIN_PAGES = new Set(["/admin/login", "/admin/forgot-password", "/admin/reset-password"]);

/**
 * Command Center Admin API prefixes gated by the `auth_token` JWT at the
 * proxy layer (in addition to per-route `requirePermission` checks).
 */
const ADMIN_API_PREFIXES = [
  "/api/v1/admin",
  "/api/v1/higher-study/admin",
  "/api/v1/english-learning/admin",
  "/api/v1/meetings/admin",
  "/api/v1/whatsapp/admin",
] as const;

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

/**
 * JWT gate for the Command Center (Rule 1c).
 *
 *   - Admin API prefixes → 401 JSON when the `auth_token` JWT is missing/invalid
 *   - /admin, /admin/*   → redirect to /admin/login?next=… (except the public
 *     auth pages above and /admin/uci which is governed by `staffGate`)
 *
 * Returns null when the request should continue down the normal path.
 */
async function adminGate(req: NextRequest): Promise<NextResponse | null> {
  const { pathname } = req.nextUrl;
  if (pathname === "/admin/uci" || pathname.startsWith("/admin/uci/")) return null;
  const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  const isAdminApi = ADMIN_API_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
  if (!isAdminPage && !isAdminApi) return null;

  // Let CORS preflight through; the route decides how to answer it.
  if (req.method === "OPTIONS") return null;

  // Public auth pages must remain reachable even if the session store is down.
  if (isAdminPage && PUBLIC_ADMIN_PAGES.has(pathname)) return null;
  const payload = await getSessionFromRequest(req);

  if (isAdminApi) {
    if (payload) return null;
    return NextResponse.json(
      {
        success: false,
        error: "unauthorized",
        message: "Authentication required.",
        data: null,
        meta: {},
        errors: ["unauthenticated"],
      },
      {
        status: 401,
        headers: { "cache-control": "no-store" },
      }
    );
  }

  // Page routes
  if (PUBLIC_ADMIN_PAGES.has(pathname)) return null;

  if (!payload) {
    const login = new URL("/admin/login", req.url);
    login.searchParams.set("next", pathname + req.nextUrl.search);
    return NextResponse.redirect(login);
  }

  return null;
}

/** A project page address: /projects/<slug>, with or without a trailing slash. */
const PROJECT_DETAIL_PATH = /^\/projects\/([^/]+)\/?$/;

/**
 * No route answers this address, so the router answers it with the
 * not-found page and status 404. It is never linked and never shown in the
 * address bar of a document request (a rewrite keeps the original address).
 */
const PROJECT_NOT_FOUND_PATH = "/_project-not-found";

/**
 * /projects/<slug> — a project a visitor may not see answers HTTP 404.
 *
 * Returns a rewrite to the not-found address, or null to let the request
 * continue to the project page.
 *
 * Next.js hands this proxy the address of a client-side navigation without
 * the marks that say it is a data request, so a data request and a document
 * request are answered the same way: the not-found page with status 404.
 * The router shows its not-found page when a data answer is a 404.
 *
 * An editor signed in with `projects.view` who asked for the preview
 * address keeps the page.
 */
async function projectGate(req: NextRequest): Promise<NextResponse | null> {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const match = PROJECT_DETAIL_PATH.exec(req.nextUrl.pathname);
  if (!match) return null;
  // Project pictures live under /projects/ (for example
  // /projects/tech360-cover.jpg). A project slug never contains a dot, so a
  // dotted segment is a file — unless a browser is asking for a page there.
  if (match[1].includes(".") && !req.headers.get("accept")?.includes("text/html")) {
    return null;
  }

  let slug: string;
  try {
    slug = decodeURIComponent(match[1]);
  } catch {
    return projectNotFound(req);
  }

  // A database failure is not "not found": let it surface as a 500, the
  // same as any other page that cannot read its record.
  const project = await db.project.findUnique({
    where: { slug },
    select: { visibility: true, confidentiality: true },
  });
  if (isPublicProject(project)) return null;

  // An editor may preview a project that exists but is not public. A
  // project that does not exist is a 404 for everyone.
  if (project && req.nextUrl.searchParams.get(PROJECT_PREVIEW_PARAM) === "1") {
    const session = await getSessionFromRequest(req);
    if (sessionMayPreviewProjects(session)) return null;
  }
  return projectNotFound(req);
}

function projectNotFound(req: NextRequest): NextResponse {
  return NextResponse.rewrite(new URL(PROJECT_NOT_FOUND_PATH, req.url), {
    headers: { "X-Robots-Tag": "noindex, nofollow" },
  });
}

// Note: proxy.ts always runs on the Node.js runtime in Next.js 16,
// so `export const runtime = "nodejs"` is not needed (and not allowed).

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // COOP (popups still allowed for OAuth/external links) + no legacy cross-domain policies.
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "X-Permitted-Cross-Domain-Policies": "none",
  // Lock down client-side feature APIs; allow same-origin microphone for Admin AI Studio STT.
  // Format: feature=(allowlist) — empty allowlist = disabled.
  "Permissions-Policy":
    "camera=(), microphone=(self), geolocation=()",
  // Content-Security-Policy — baseline restriction against XSS/data exfiltration.
  // Staged hardening (Finding 3): production removes 'unsafe-eval'. 'unsafe-inline'
  // remains for Next.js inline scripts/styles until nonce/hash CSP is rolled out.
  // Remaining exception: script-src/style-src 'unsafe-inline' — removal requires
  // nonce propagation through Next.js rendering pipeline; track as follow-up.
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://cloudflareinsights.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "upgrade-insecure-requests",
  ].join("; "),
};

function buildCsp(nonce?: string): string {
  const isDev = process.env.NODE_ENV !== "production";
  let csp = SECURITY_HEADERS["Content-Security-Policy"];
  if (isDev) {
    csp = csp
      .replace(
        "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://static.cloudflareinsights.com",
      )
      .replace(
        "frame-ancestors 'none'",
        "frame-ancestors 'self' https://*.e2b.app https://*.space-z.ai",
      )
      .replace("; upgrade-insecure-requests", "");
  }
  if (nonce) {
    // Nonce replaces 'unsafe-inline' in script-src (browsers ignore 'unsafe-inline'
    // whenever a nonce is present, so leaving it gives false assurance).
    csp = csp.replace(
      /script-src 'self' 'unsafe-inline'/,
      `script-src 'self' 'nonce-${nonce}'`,
    );
  }
  return csp;
}

function applySecurityHeaders(response: NextResponse, nonce?: string): NextResponse {
  const csp = buildCsp(nonce);
  if (process.env.NODE_ENV !== "production") {
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      response.headers.set(key, key === "Content-Security-Policy" ? csp : value);
    }
    response.headers.set("X-Frame-Options", "SAMEORIGIN");
    return response;
  }

  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(key, key === "Content-Security-Policy" ? csp : value);
  }
  response.headers.set(
    "Strict-Transport-Security",
    "max-age=63072000; includeSubDomains; preload"
  );
  return response;
}

export async function proxy(req: NextRequest) {
  // Per-response CSP nonce (migration: 'unsafe-inline' retained until every
  // inline script carries its nonce; see @/lib/security/nonce).
  const nonce = generateNonce();
  // ── CSRF gate (cookie-authenticated mutations) ─────────────────────
  // Runs before any database work so a forged request is cheap to reject.
  const csrf = checkCsrf(req);
  if (!csrf.ok) {
    return applySecurityHeaders(
      NextResponse.json(
        {
          success: false,
          error: "csrf_rejected",
          message: "Cross-origin request rejected.",
          data: null,
          meta: {},
          errors: ["csrf_rejected", csrf.reason],
        },
        { status: 403, headers: { "cache-control": "no-store" } },
      ),
      nonce,
    );
  }

  // ── Command Center JWT gate (/admin, /api/v1/*/admin/*) ─────────────
  const adminDenied = await adminGate(req);
  if (adminDenied) {
    return applySecurityHeaders(adminDenied, nonce);
  }

  // ── Staff RBAC gate (ALO Education dashboards, UCI/UMC APIs) ────────
  const gated = await staffGate(req);
  if (gated) {
    return applySecurityHeaders(gated, nonce);
  }

  // ── Request counter (read by /api/health/deep) ─────────────────────
  incrementRequestCount();

  // ── Resolve request ID ─────────────────────────────────────────────
  const incomingId = req.headers.get("x-request-id");
  const requestId = incomingId || generateRequestId();

  // Forward the request ID to the downstream route handler by rewriting
  // the inbound request headers. Route handlers (and the observability
  // wrapper) read it via `req.headers.get("x-request-id")`.
  // Trust only X-Real-IP, overwritten by the configured reverse proxy. All
  // downstream X-Forwarded-For consumers receive the normalized address, not
  // the caller-controlled prefix that Nginx appends to its header.
  const requestHeaders = normalizeProxyIpHeaders(req.headers);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("x-nonce", nonce);
  // Forward CSP on request headers so Next.js stamps its inline scripts with the nonce.
  requestHeaders.set("Content-Security-Policy", buildCsp(nonce));

  // ── Project routes: a project a visitor may not see answers 404 ─────
  const projectMissing = await projectGate(req);
  if (projectMissing) {
    projectMissing.headers.set("x-request-id", requestId);
    return applySecurityHeaders(projectMissing, nonce);
  }

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });

  // ── Echo the request ID back on the response ───────────────────────
  response.headers.set("x-request-id", requestId);

  return applySecurityHeaders(response, nonce);
}

export const config = {
  // Match all routes EXCEPT Next.js static chunks, image optimizer, and
  // root/public static asset directories. Never exclude `/admin/*` or `/api/*`
  // even when a URL path happens to end with a static-looking file extension.
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico$|favicon\\.svg$|icon$|apple-icon$|manifest\\.webmanifest$|robots\\.txt$|sitemap\\.xml$|(?:images|assets|fonts|icons|brand)/.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|css|js|map)$).*)",
  ],
};
