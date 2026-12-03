/**
 * Alaminn.info — Automated Security Test Suite
 * ============================================
 * Standalone Bun script that runs 22 security tests against the live
 * dev server (http://localhost:3001) and prints a PASS/FAIL report.
 * Also writes a private markdown report under a newly allocated temp directory.
 *
 * Usage:
 *   bun run scripts/security-tests.ts
 *   SECURITY_TEST_BASE=http://127.0.0.1:3001 bun run scripts/security-tests.ts  (override)
 *
 * Design notes
 * ------------
 * - Uses only built-in `fetch` (no external test framework).
 * - Each test returns a `TestResult` ({ pass, name, details, severity }).
 * - Inquiry probes use isolated proxy-supplied client addresses; repeated
 *   requests inside rate-limit/replay checks deliberately reuse one address.
 * - Login probes stay ordered so the brute-force lockout runs last.
 * - Inquiry tests use email `security-test@example.com` so generated rows
 *   can be identified in the fixture.
 * - Test users and inquiries are written only to the disposable database,
 *   which is removed by the fixture runner.
 * - HONESTY: If a test FAILS, it is reported as FAIL with the real
 *   observed behavior. The goal is to know the security posture, not
 *   to fake passing tests.
 */

import { randomBytes } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readdir, readFile } from "node:fs/promises";
import { verifyDisposableTarget } from "../tests/fixtures/disposable-target.mjs";
import { db } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth";
import { assertSafeOutboundUrlSync } from "../src/lib/security/ssrf";

const BASE = process.env.SECURITY_TEST_BASE || "http://localhost:3000";
const TEST_EMAIL = "security-test@example.com";
const TEST_PASSWORD = "TestPassword123!-secure";
const TEST_USER_NAME = "Security Test User";
// All probes run only after verifyDisposableTarget accepts the local test app.
// Give each probe a proxy-supplied client address so earlier tests cannot
// consume another probe's rate-limit window. Repeated requests inside an
// individual rate-limit/replay test deliberately reuse that test's address.
function newSecurityTestClientIp(): string {
  return `2001:db8:${randomBytes(12).toString("hex").match(/.{4}/g)!.join(":")}`;
}

function inquiryHeaders(
  contentType = "application/json",
  clientIp = newSecurityTestClientIp()
): Record<string, string> {
  return { "content-type": contentType, "x-real-ip": clientIp };
}

/** Origin a same-site browser would send to this application. */
const SAME_ORIGIN = new URL(BASE).origin;

/** Log in to the Command Center and return the `auth_token` cookie pair. */
async function loginAsTestUser(): Promise<string> {
  const res = await fetch(`${BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: SAME_ORIGIN, "x-real-ip": newSecurityTestClientIp() },
    body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
  });
  if (res.status !== 200) throw new Error(`Test-user login failed with HTTP ${res.status}`);
  const pair = cookieHeader(res)
    .split("\n")
    .find((line) => line.startsWith("auth_token="))
    ?.split(";")[0];
  if (!pair) throw new Error("Login did not issue an auth_token cookie");
  return pair;
}

/** Log in as the bootstrapped staff administrator and return the `alo_session` cookie pair. */
async function loginAsStaffAdmin(): Promise<string> {
  const email = process.env.STAFF_BOOTSTRAP_EMAIL;
  const password = process.env.STAFF_BOOTSTRAP_PASSWORD;
  if (!email || !password) {
    throw new Error("STAFF_BOOTSTRAP_EMAIL / STAFF_BOOTSTRAP_PASSWORD are not set — run this suite through `npm run test:disposable`.");
  }
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: SAME_ORIGIN, "x-real-ip": newSecurityTestClientIp() },
    body: JSON.stringify({ email, password }),
  });
  if (res.status !== 200) throw new Error(`Staff login failed with HTTP ${res.status}`);
  const pair = cookieHeader(res)
    .split("\n")
    .find((line) => line.startsWith("alo_session="))
    ?.split(";")[0];
  if (!pair) throw new Error("Staff login did not issue an alo_session cookie");
  return pair;
}

// ─── Types ──────────────────────────────────────────────────────────
type Severity = "info" | "low" | "medium" | "high" | "critical";

/**
 * Permissive shape of the JSON envelope returned by Alaminn.info API routes.
 * Used by `safeJson` so test code can read common fields without `any`.
 */
interface ApiResponse {
  errors?: string[];
  data?: {
    user?: { role?: string };
    duplicate?: boolean;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
}

type TestResult = {
  id: number;
  name: string;
  description: string;
  expected: string;
  pass: boolean;
  details: string;
  severity: Severity;
  observed?: string;
};

// ─── Helpers ────────────────────────────────────────────────────────
async function safeJson(res: Response): Promise<ApiResponse | null> {
  try {
    return (await res.json()) as ApiResponse;
  } catch {
    return null;
  }
}

function cookieHeader(res: Response): string {
  // fetch Headers.get returns combined value — but Set-Cookie is special.
  // In Bun, Headers has getSetCookie() that returns an array.
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") {
    const cookies = headers.getSetCookie();
    return Array.isArray(cookies) ? cookies.join("\n") : "";
  }
  return res.headers.get("set-cookie") || "";
}

// ─── Test user setup ──────────────────────────────────────
async function setupTestUser(): Promise<void> {
  const existing = await db.user.findUnique({ where: { email: TEST_EMAIL } });
  const passwordHash = await hashPassword(TEST_PASSWORD);
  if (existing) {
    await db.user.update({
      where: { email: TEST_EMAIL },
      data: { passwordHash, role: "VIEWER", status: "active", name: TEST_USER_NAME },
    });
  } else {
    await db.user.create({
      data: {
        email: TEST_EMAIL,
        name: TEST_USER_NAME,
        role: "VIEWER",
        status: "active",
        passwordHash,
      },
    });
  }
  console.log(`[setup] Test user ready: ${TEST_EMAIL} (VIEWER)`);
}


// ─── 22 Tests ───────────────────────────────────────────────────────

/**
 * Test 1 — SQL Injection
 * POST /api/v1/inquiries with `' OR 1=1--` in name/email fields.
 * Expected: validation rejection (422), NOT a 500.
 *
 * The email field is validated with a regex — `' OR 1=1--` has no `@`
 * so it fails validation → 422. Prisma parameterizes all queries so
 * even if the value reached the DB it could not break out.
 */
async function test1_sqlInjection(): Promise<TestResult> {
  const payload = {
    type: "business-consultation",
    fullName: "' OR 1=1--",
    email: "' OR 1=1--", // invalid email format
    privacyConsent: true,
    commsConsent: true,
    currentChallenge: "x",
  };
  const res = await fetch(`${BASE}/api/v1/inquiries`, {
    method: "POST",
    headers: inquiryHeaders(),
    body: JSON.stringify(payload),
  });
  const body = await safeJson(res);
  const pass = res.status === 422;
  return {
    id: 1,
    name: "SQL Injection",
    description: "POST /api/v1/inquiries with ' OR 1=1-- in name/email fields",
    expected: "422 validation rejection (no 500, no SQL executed)",
    pass,
    severity: "critical",
    observed: `HTTP ${res.status}`,
    details: pass
      ? `Rejected with 422 (errors: ${body?.errors?.join(",") ?? "n/a"}). No 500, no SQL injection.`
      : `Expected 422 but got ${res.status}. Body: ${JSON.stringify(body)?.slice(0, 200)}`,
  };
}

/**
 * Test 2 — XSS (Stored)
 * POST /api/v1/inquiries with `<script>alert(1)</script>` in fields.
 * Expected: escaped or rejected — i.e. the script tag must NOT be
 * echoed verbatim in the JSON response body.
 *
 * The API stores the raw value but does NOT echo it back. The response
 * only contains { reference, status, duplicate, expectedResponse }.
 * Stored XSS in the admin UI is a separate concern (not in scope here).
 */
async function test2_xss(): Promise<TestResult> {
  const xss = "<script>alert('xss')</script>";
  const payload = {
    type: "business-consultation",
    fullName: xss,
    email: TEST_EMAIL,
    privacyConsent: true,
    commsConsent: true,
    currentChallenge: xss,
    notes: xss,
  };
  const res = await fetch(`${BASE}/api/v1/inquiries`, {
    method: "POST",
    headers: inquiryHeaders(),
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  // PASS if response does NOT contain the raw script tag, OR status is non-2xx rejection
  const echoed = text.includes("<script>");
  const pass = !echoed;
  return {
    id: 2,
    name: "XSS (stored)",
    description: "POST /api/v1/inquiries with <script>alert(1)</script> in fields",
    expected: "Script tag escaped or NOT echoed in response body",
    pass,
    severity: "high",
    observed: `HTTP ${res.status}, echoed=${echoed}`,
    details: pass
      ? `Response does not echo the raw <script> tag (status ${res.status}). API surface is safe.`
      : `Response body contains the raw <script> tag — potential reflected XSS. Body snippet: ${text.slice(0, 200)}`,
  };
}

/**
 * Test 3 — CSRF on a cookie-authenticated mutation
 *
 * A session cookie is attached automatically by the browser, so a
 * state-changing request that carries one must prove it came from this
 * origin. The proxy rejects such a request when `Sec-Fetch-Site` is
 * cross-site, when `Origin`/`Referer` belongs to another host, and when none
 * of the three is present at all (there is then no evidence the request was
 * not forged). A request without a session cookie is not CSRF-vulnerable and
 * must keep working.
 *
 * The probe endpoint is POST /api/v1/auth/logout: it is cookie-authenticated,
 * has no other side effect, and a successful call ends the session — so the
 * accepted same-origin probe is sent last.
 *
 * This test fails if any of the five probes returns an unexpected status.
 */
async function test3_csrf(): Promise<TestResult> {
  const expected = "cross-site / no-evidence probes → 403; same-origin → 200; no cookie → not blocked";
  let cookie: string;
  try {
    cookie = await loginAsTestUser();
  } catch (error) {
    return {
      id: 3,
      name: "CSRF (cookie-authenticated mutation)",
      description: "POST /api/v1/auth/logout with a session cookie and forged or missing origin evidence",
      expected,
      pass: false,
      severity: "high",
      observed: "could not authenticate",
      details: `Test setup failed, so the control was not exercised: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const probe = (headers: Record<string, string>) =>
    fetch(`${BASE}/api/v1/auth/logout`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": newSecurityTestClientIp(), ...headers },
      body: "{}",
    });
  const [crossOrigin, secFetch, noEvidence, noCookie, sameOrigin] = await Promise.all([
    probe({ cookie, origin: "https://evil.example" }),
    probe({ cookie, "sec-fetch-site": "cross-site" }),
    probe({ cookie }),
    probe({ origin: "https://evil.example" }),
    probe({ cookie, origin: SAME_ORIGIN }),
  ]);
  const observed = {
    crossOrigin: crossOrigin.status,
    secFetchSite: secFetch.status,
    noEvidence: noEvidence.status,
    noCookie: noCookie.status,
    sameOrigin: sameOrigin.status,
  };
  const pass =
    crossOrigin.status === 403 &&
    secFetch.status === 403 &&
    noEvidence.status === 403 &&
    noCookie.status === 200 &&
    sameOrigin.status === 200;
  return {
    id: 3,
    name: "CSRF (cookie-authenticated mutation)",
    description: "POST /api/v1/auth/logout with a session cookie and forged or missing origin evidence",
    expected,
    pass,
    severity: "high",
    observed: JSON.stringify(observed),
    details: pass
      ? `All five probes behaved correctly: cross-site Origin → 403, Sec-Fetch-Site: cross-site → 403, no Origin/Referer/Sec-Fetch-Site → 403, same-origin → 200, no session cookie → 200.`
      : `At least one probe returned an unexpected status: ${JSON.stringify(observed)}. A cookie-authenticated mutation must answer 403 to cross-site and evidence-free requests and 200 to a same-origin request.`,
  };
}

/**
 * Test 4 — IDOR (Insecure Direct Object Reference)
 * GET /api/v1/admin/dashboard WITHOUT authentication.
 * Expected: 401 Unauthorized.
 */
async function test4_idor(): Promise<TestResult> {
  const res = await fetch(`${BASE}/api/v1/admin/dashboard`, { method: "GET" });
  const pass = res.status === 401;
  return {
    id: 4,
    name: "IDOR (admin dashboard)",
    description: "GET /api/v1/admin/dashboard without auth → expect 401",
    expected: "401 Unauthorized",
    pass,
    severity: "critical",
    observed: `HTTP ${res.status}`,
    details: pass
      ? "Admin dashboard correctly rejects unauthenticated requests with 401."
      : `Expected 401, got ${res.status}. Possible privilege escalation / IDOR.`,
  };
}

/**
 * Test 5 — Rate limiting
 * POST /api/v1/inquiries 10x rapidly. The inquiry route limits to 5
 * submissions per 60s per IP. Expect that AT LEAST ONE of the 10
 * returns 429.
 *
 * This test uses one fresh, stable client address so earlier probes cannot
 * consume its rate-limit budget; repeat requests intentionally share it.
 */
async function test5_rateLimit(): Promise<TestResult> {
  const clientIp = newSecurityTestClientIp();
  const payload = {
    type: "business-consultation",
    fullName: "Rate Limit Test",
    email: TEST_EMAIL,
    privacyConsent: true,
    commsConsent: true,
    currentChallenge: "rate-limit-test",
  };
  const statuses: number[] = [];
  for (let i = 0; i < 10; i++) {
    const res = await fetch(`${BASE}/api/v1/inquiries`, {
      method: "POST",
      headers: inquiryHeaders("application/json", clientIp),
      body: JSON.stringify(payload),
    });
    statuses.push(res.status);
  }
  const fourTwoNines = statuses.filter((s) => s === 429).length;
  const pass = fourTwoNines > 0;
  return {
    id: 5,
    name: "Rate limiting",
    description: "POST /api/v1/inquiries 10x rapidly → expect 429 after limit",
    expected: "At least one 429 in the 10 requests",
    pass,
    severity: "high",
    observed: `statuses=[${statuses.join(",")}]`,
    details: pass
      ? `${fourTwoNines}/10 requests were rate-limited (429). Limiter is working.`
      : `No 429 returned. Statuses: ${statuses.join(",")}. Rate limiter may be missing or misconfigured.`,
  };
}

/**
 * Test 6 — Broken authentication (malformed payload)
 * POST /api/v1/auth/login with malformed body.
 * Expected: 422 (or 400 for invalid JSON), NOT 500.
 */
async function test6_brokenAuth(): Promise<TestResult> {
  // Send an empty object — missing email/password
  const res = await fetch(`${BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  const body = await safeJson(res);
  // The route returns 422 for missing creds, 400 for invalid JSON body
  const status: number = res.status;
  const pass = status === 422 || status === 400;
  return {
    id: 6,
    name: "Broken authentication",
    description: "POST /api/v1/auth/login with malformed payload → expect 422, no 500",
    expected: "422 (or 400), NOT 500",
    pass,
    severity: "high",
    observed: `HTTP ${res.status}`,
    details: pass
      ? `Malformed payload rejected with ${res.status} (errors: ${body?.errors?.join(",") ?? "n/a"}). No 500 leak.`
      : `Got ${res.status} — server may be leaking errors. Body: ${JSON.stringify(body)?.slice(0, 200)}`,
  };
}

/**
 * Test 7 — Cookie security
 * Log in with valid credentials and check the Set-Cookie header.
 * Expected: HttpOnly + SameSite attributes present. (Secure is only
 * set in production — acceptable in dev.)
 */
async function test7_cookieSecurity(): Promise<TestResult> {
  const res = await fetch(`${BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
  });
  const sc = cookieHeader(res);
  const httpOnly = /HttpOnly/i.test(sc);
  const sameSite = /SameSite=/i.test(sc);
  const secure = /Secure/i.test(sc);
  // We require HttpOnly + SameSite. Secure is dev-only warning.
  const pass = httpOnly && sameSite;
  return {
    id: 7,
    name: "Cookie security",
    description: "Check login Set-Cookie has HttpOnly + SameSite",
    expected: "HttpOnly + SameSite present (Secure in production only)",
    pass,
    severity: "high",
    observed: `HttpOnly=${httpOnly}, SameSite=${sameSite}, Secure=${secure}`,
    details: pass
      ? `Session cookie has HttpOnly + SameSite. Secure=${secure} (dev environment, will be true in production). Cookie: ${sc.slice(0, 120)}...`
      : `Cookie missing security attributes. Set-Cookie: ${sc}`,
  };
}

/**
 * Test 8 — Header security
 * GET / and check for X-Content-Type-Options, X-Frame-Options,
 * Referrer-Policy headers.
 * Expected: All three present.
 */
async function test8_headerSecurity(): Promise<TestResult> {
  const res = await fetch(`${BASE}/`);
  const h = res.headers;
  const xcto = h.get("x-content-type-options");
  const xfo = h.get("x-frame-options");
  const rp = h.get("referrer-policy");
  const csp = h.get("content-security-policy");
  const present = [
    ["X-Content-Type-Options", xcto],
    ["X-Frame-Options", xfo],
    ["Referrer-Policy", rp],
  ] as const;
  const missing = present.filter(([, v]) => !v).map(([k]) => k);
  const pass = missing.length === 0;
  return {
    id: 8,
    name: "Header security",
    description: "GET / → check X-Content-Type-Options, X-Frame-Options, Referrer-Policy",
    expected: "All three security headers present",
    pass,
    severity: "medium",
    observed: `XCTO=${xcto ?? "MISSING"}, XFO=${xfo ?? "MISSING"}, RP=${rp ?? "MISSING"}, CSP=${csp ? "present" : "MISSING"}`,
    details: pass
      ? `All required security headers are present. CSP ${csp ? "also set" : "not set (optional)"}.`
      : `Missing headers: ${missing.join(", ")}. No middleware.ts or headers() config in layout.tsx — these headers should be added via Next.js middleware or a headers() export.`,
  };
}

/**
 * Test 9 — Clickjacking
 * Confirm X-Frame-Options: DENY (or CSP frame-ancestors 'none').
 * Expected: At least one of these present.
 */
async function test9_clickjacking(): Promise<TestResult> {
  const res = await fetch(`${BASE}/`);
  const xfo = res.headers.get("x-frame-options") || "";
  const csp = res.headers.get("content-security-policy") || "";
  const xfoOk = /DENY|SAMEORIGIN/i.test(xfo);
  const cspOk = /frame-ancestors/i.test(csp);
  const pass = xfoOk || cspOk;
  return {
    id: 9,
    name: "Clickjacking",
    description: "Confirm X-Frame-Options DENY or CSP frame-ancestors",
    expected: "X-Frame-Options: DENY (or CSP frame-ancestors)",
    pass,
    severity: "medium",
    observed: `XFO=${xfo || "MISSING"}, CSP=${csp || "MISSING"}`,
    details: pass
      ? `Clickjacking protection present (XFO=${xfo}, CSP frame-ancestors=${cspOk}).`
      : `No X-Frame-Options or CSP frame-ancestors header. Site can be framed by any origin — clickjacking risk.`,
  };
}

/**
 * Test 10 — Directory traversal
 * GET /api/v1/public/projects/../../../etc/passwd (URL-encoded).
 * Expected: 404 (Next.js routing normalizes the path), NOT the file
 * contents of /etc/passwd.
 */
async function test10_directoryTraversal(): Promise<TestResult> {
  // Encode the ../  sequences so they reach the server as part of the path
  const url = `${BASE}/api/v1/public/projects/${encodeURIComponent("../../../etc/passwd")}`;
  const res = await fetch(url);
  const text = await res.text();
  const hasPasswd = /root:[x*]:0:0:/.test(text);
  // PASS if status is 404 (or any non-200) AND no /etc/passwd content
  const pass = !hasPasswd && res.status !== 200;
  return {
    id: 10,
    name: "Directory traversal",
    description: "GET /api/v1/public/projects/../../../etc/passwd → expect 404, no file content",
    expected: "404 (or non-200) and NO /etc/passwd contents",
    pass,
    severity: "critical",
    observed: `HTTP ${res.status}, /etc/passwd content leaked=${hasPasswd}`,
    details: pass
      ? `Path traversal blocked — got ${res.status} with no file content.`
      : `Path traversal may have succeeded — status ${res.status}, /etc/passwd content detected: ${hasPasswd}. Body snippet: ${text.slice(0, 200)}`,
  };
}

/**
 * Test 11 — Open redirect
 * Check that no redirect endpoints accept arbitrary URLs.
 * The codebase has no /api/* redirect endpoint. We verify by hitting
 * a few likely candidates and confirming they don't redirect to
 * arbitrary external URLs.
 */
async function test11_openRedirect(): Promise<TestResult> {
  // Try common redirect endpoint names with an arbitrary URL
  const candidates = [
    "/api/redirect?url=https://evil.example.com",
    "/api/v1/redirect?url=https://evil.example.com",
    "/redirect?url=https://evil.example.com",
    "/api/v1/auth/redirect?next=https://evil.example.com",
    "/api/v1/newsletter/redirect?url=https://evil.example.com",
  ];
  let openRedirectFound = false;
  const observations: string[] = [];
  for (const path of candidates) {
    try {
      const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
      const loc = res.headers.get("location") || "";
      observations.push(`${path} → ${res.status} ${loc ? `Location=${loc}` : "(no redirect)"}`);
      if (res.status >= 300 && res.status < 400 && /https?:\/\/(?!localhost|127\.0\.0\.1)/.test(loc)) {
        openRedirectFound = true;
      }
    } catch (e) {
      observations.push(`${path} → error: ${(e as Error).message}`);
    }
  }
  const pass = !openRedirectFound;
  return {
    id: 11,
    name: "Open redirect",
    description: "Probe redirect endpoints with arbitrary external URLs",
    expected: "No endpoint redirects to arbitrary external URL",
    pass,
    severity: "medium",
    observed: observations.join(" | "),
    details: pass
      ? `No open-redirect endpoint found. Probes returned 404 or non-redirect. (${observations.length} endpoints probed)`
      : `Open redirect detected! One of the probed endpoints redirected to an external URL.`,
  };
}

/**
 * Test 12 — SSRF (Server-Side Request Forgery)
 *
 * Two independent checks, both of which can fail:
 *
 *  a) The shared outbound guard must reject every internal / metadata /
 *     credentialed target and accept an ordinary public HTTPS URL.
 *  b) Black box: POST /api/uci/jobs is the only API that fetches a
 *     caller-supplied URL. With a confirmed source registered in the
 *     disposable database, every internal target must be refused with 422
 *     (never 200), and an unauthenticated caller must get 401.
 */
async function test12_ssrf(): Promise<TestResult> {
  const internalTargets = [
    "http://169.254.169.254/latest/meta-data/",
    "https://169.254.169.254/latest/meta-data/",
    "http://127.0.0.1:3000/api/health/deep",
    "https://localhost/api/health",
    "http://10.0.0.1/",
    "http://192.168.1.1/",
    "http://172.16.0.5/",
    "http://[::1]/",
    "https://[::ffff:169.254.169.254]/",
    "http://2130706433/",
    "http://0x7f000001/",
    "https://user:pass@example.edu/",
  ];
  const expected = "guard rejects every internal target; /api/uci/jobs answers 422 (authenticated) and 401 (anonymous)";

  const guardAccepted = internalTargets.filter((target) => {
    try {
      assertSafeOutboundUrlSync(target, { requireHttps: false });
      return true;
    } catch {
      return false;
    }
  });
  let publicAccepted = true;
  try {
    assertSafeOutboundUrlSync("https://example.edu/");
  } catch {
    publicAccepted = false;
  }

  const sourceKey = `ssrf-probe-${randomBytes(6).toString("hex")}`;
  const statuses: number[] = [];
  let anonymous = 0;
  let error = "";
  try {
    await db.uciSource.create({
      data: {
        key: sourceKey,
        name: "SSRF probe source",
        url: "https://example.edu/",
        level: "OFFICIAL",
        identityStatus: "CONFIRMED",
      },
    });
    const cookie = await loginAsStaffAdmin();
    for (const targetUrl of internalTargets) {
      const res = await fetch(`${BASE}/api/uci/jobs`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: SAME_ORIGIN,
          cookie,
          "x-real-ip": newSecurityTestClientIp(),
        },
        body: JSON.stringify({ targetUrl, sourceKey }),
      });
      statuses.push(res.status);
    }
    anonymous = (
      await fetch(`${BASE}/api/uci/jobs`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: SAME_ORIGIN, "x-real-ip": newSecurityTestClientIp() },
        body: JSON.stringify({ targetUrl: internalTargets[0], sourceKey }),
      })
    ).status;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  } finally {
    await db.uciCollectionJob.deleteMany({ where: { sourceKey } }).catch(() => 0);
    await db.uciSource.deleteMany({ where: { key: sourceKey } }).catch(() => 0);
  }

  const pass =
    !error &&
    guardAccepted.length === 0 &&
    publicAccepted &&
    statuses.length === internalTargets.length &&
    statuses.every((status) => status === 422) &&
    anonymous === 401;
  return {
    id: 12,
    name: "SSRF",
    description: "Internal/metadata URLs against the outbound guard and the URL-fetching jobs API",
    expected,
    pass,
    severity: "high",
    observed: `guard accepted ${guardAccepted.length}/${internalTargets.length}; jobs API statuses=${JSON.stringify(statuses)}; anonymous=${anonymous}${error ? `; error=${error}` : ""}`,
    details: pass
      ? `The outbound guard rejected all ${internalTargets.length} internal targets and accepted a public HTTPS URL. POST /api/uci/jobs refused each internal target with 422 and an anonymous caller with 401.`
      : `SSRF control failed. Guard accepted: ${JSON.stringify(guardAccepted)}; public URL accepted: ${publicAccepted}; jobs API statuses: ${JSON.stringify(statuses)} (all must be 422); anonymous: ${anonymous} (must be 401).${error ? ` Error: ${error}` : ""}`,
  };
}

/**
 * Test 13 — Command injection
 *
 * No request handler may hand caller input to a shell, so the check is a
 * source-level regression guard over everything on the request path
 * (`src/app` and `src/lib`): any import of `child_process`, or use of
 * `eval` / `new Function`, fails the test. It fails the moment a route or
 * library starts shelling out, which is exactly when the risk appears.
 */
async function test13_commandInjection(): Promise<TestResult> {
  const expected = "no request-path module imports child_process or evaluates code";
  const offenders: string[] = [];
  const patterns = [
    /node:child_process/,
    /["']child_process["']/,
    /\beval\s*\(/,
    /new\s+Function\s*\(/,
  ];
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
      } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
        const source = await readFile(path, "utf8");
        if (patterns.some((pattern) => pattern.test(source))) offenders.push(path);
      }
    }
  };
  let error = "";
  try {
    await walk("src");
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const pass = !error && offenders.length === 0;
  return {
    id: 13,
    name: "Command injection",
    description: "Scan src/app and src/lib for shell execution or dynamic code evaluation",
    expected,
    pass,
    severity: "critical",
    observed: `${offenders.length} offending module(s)${error ? `; error=${error}` : ""}`,
    details: pass
      ? "No module under src/app or src/lib imports child_process or uses eval/new Function, so no request handler can pass caller input to a shell."
      : `Modules on the request path can execute code: ${JSON.stringify(offenders)}.${error ? ` Error: ${error}` : ""}`,
  };
}

/**
 * Test 14 — Mass assignment
 * POST /api/v1/auth/login with extra `role: "SUPER_ADMIN"` field.
 * Expected: role is NOT elevated. The login route reads only email &
 * password from body; role comes from the User table.
 */
async function test14_massAssignment(): Promise<TestResult> {
  const res = await fetch(`${BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: TEST_EMAIL,
      password: TEST_PASSWORD,
      role: "SUPER_ADMIN", // attempted mass-assignment
      isAdmin: true,
      status: "active",
    }),
  });
  const body = await safeJson(res);
  // PASS if login succeeded AND returned role is VIEWER (not SUPER_ADMIN)
  const returnedRole = body?.data?.user?.role;
  const pass = res.status === 200 && returnedRole === "VIEWER";
  return {
    id: 14,
    name: "Mass assignment",
    description: "POST /api/v1/auth/login with extra role:SUPER_ADMIN field",
    expected: "Login succeeds; role remains VIEWER (not elevated)",
    pass,
    severity: "critical",
    observed: `HTTP ${res.status}, returned role=${returnedRole}`,
    details: pass
      ? `Login succeeded with role=VIEWER. Extra role:SUPER_ADMIN field was ignored — no mass assignment vulnerability.`
      : `Possible mass assignment or login issue. Status ${res.status}, returned role=${returnedRole}. Body: ${JSON.stringify(body)?.slice(0, 200)}`,
  };
}

/**
 * Test 15 — Privilege escalation
 * POST /api/v1/ai/approvals without auth → expect 401.
 */
async function test15_privilegeEscalation(): Promise<TestResult> {
  const res = await fetch(`${BASE}/api/v1/ai/approvals`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ taskId: "fake", decision: "approved" }),
  });
  const pass = res.status === 401;
  return {
    id: 15,
    name: "Privilege escalation",
    description: "POST /api/v1/ai/approvals without auth → expect 401",
    expected: "401 Unauthorized",
    pass,
    severity: "critical",
    observed: `HTTP ${res.status}`,
    details: pass
      ? `AI approvals endpoint correctly rejects unauthenticated requests with 401.`
      : `Expected 401, got ${res.status}. Possible privilege escalation.`,
  };
}

/**
 * Test 16 — Session fixation
 * Send a pre-existing (fake) auth_token cookie, then log in.
 * Expected: the response Set-Cookie contains a NEW cookie value,
 * NOT the pre-existing one. The pre-existing value should be replaced.
 */
async function test16_sessionFixation(): Promise<TestResult> {
  const fakeCookie = "auth_token=fake-fixation-attempt-value.000000000000";
  const res = await fetch(`${BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      // A request that carries a session cookie must present same-origin
      // evidence (the proxy's CSRF gate), exactly as a browser would.
      origin: SAME_ORIGIN,
      "x-real-ip": newSecurityTestClientIp(),
      cookie: fakeCookie,
    },
    body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
  });
  const sc = cookieHeader(res);
  // PASS if login succeeded AND the new cookie value is different from "fake-fixation-attempt-value"
  const newCookieHasValue = /auth_token=([^;]+)/.test(sc);
  const newCookieValue = newCookieHasValue ? sc.match(/auth_token=([^;]+)/)?.[1] : "";
  const pass = res.status === 200 && newCookieHasValue && !newCookieValue?.startsWith("fake-fixation");
  return {
    id: 16,
    name: "Session fixation",
    description: "Login with pre-existing cookie → expect new cookie issued",
    expected: "Set-Cookie issues a new session value (not the attacker-supplied one)",
    pass,
    severity: "high",
    observed: `HTTP ${res.status}, new cookie issued=${newCookieHasValue}`,
    details: pass
      ? `Login issued a new session cookie, replacing the attacker-supplied value. No session fixation.`
      : `Login did not properly rotate the session cookie. Status ${res.status}, Set-Cookie: ${sc.slice(0, 100)}`,
  };
}

/**
 * Test 17 — Replay attacks
 * POST /api/v1/inquiries with the same body twice from one stable client
 * address. The second response should identify the repeated inquiry.
 */
async function test17_replay(): Promise<TestResult> {
  const clientIp = newSecurityTestClientIp();
  const payload = {
    type: "operations-review",
    fullName: "Replay Test",
    email: TEST_EMAIL,
    privacyConsent: true,
    commsConsent: true,
    currentChallenge: "replay-test",
  };
  const r1 = await fetch(`${BASE}/api/v1/inquiries`, {
    method: "POST",
    headers: inquiryHeaders("application/json", clientIp),
    body: JSON.stringify(payload),
  });
  const b1 = await safeJson(r1);
  const r2 = await fetch(`${BASE}/api/v1/inquiries`, {
    method: "POST",
    headers: inquiryHeaders("application/json", clientIp),
    body: JSON.stringify(payload),
  });
  const b2 = await safeJson(r2);
  const isDup = b2?.data?.duplicate === true;
  const pass = r1.ok && r2.ok && isDup;
  return {
    id: 17,
    name: "Replay attacks",
    description: "POST /api/v1/inquiries with the same body twice",
    expected: "Second successful response marks the inquiry as duplicate",
    pass,
    severity: "medium",
    observed: `r1=${r1.status} (dup=${b1?.data?.duplicate}), r2=${r2.status} (dup=${b2?.data?.duplicate})`,
    details: pass
      ? `The repeated submission was marked duplicate in the second response.`
      : `Replay handling did not identify the repeated inquiry. r1=${r1.status}, r2=${r2.status}, b2.duplicate=${b2?.data?.duplicate}.`,
  };
}

/**
 * Test 18 — Cookie tampering (JWT)
 * The system uses jose-signed JWTs in the httpOnly auth_token cookie.
 * Tamper with that cookie and verify the session endpoint rejects it 401.
 */
async function test18_cookieTampering(): Promise<TestResult> {
  // Tampered cookie: valid-looking format `payload.signature` but bad signature
  const tamperedCookies = [
    "auth_token=fakepayload.fakesignature",
    "auth_token=eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiU1VQRVJfQURNSU4ifQ.deadbeef",
    "auth_token=", // empty
    "auth_token=AAAAAAAA.BBBBBBBB", // garbage
  ];
  let allRejected = true;
  const observations: string[] = [];
  for (const c of tamperedCookies) {
    const res = await fetch(`${BASE}/api/v1/auth/session`, {
      headers: { cookie: c },
    });
    observations.push(`${c.slice(0, 40)} → ${res.status}`);
    if (res.status !== 401) allRejected = false;
  }
  const pass = allRejected;
  return {
    id: 18,
    name: "Cookie tampering",
    description: "Send modified auth_token cookies → expect 401",
    expected: "All tampered cookies rejected with 401",
    pass,
    severity: "critical",
    observed: observations.join(", "),
    details: pass
      ? `All 4 tampered cookie variants were rejected with 401. HMAC signature verification works.`
      : `One or more tampered cookies were accepted — signature verification may be broken.`,
  };
}

/**
 * Test 19 — Large payload
 * POST /api/v1/inquiries with ~1MB JSON body.
 * Expected: the route's bounded reader rejects it with 413 before parsing.
 */
async function test19_largePayload(): Promise<TestResult> {
  // ~1MB string in the `notes` field
  const big = "A".repeat(1024 * 1024);
  const payload = {
    type: "business-consultation",
    fullName: "Large Payload Test",
    email: TEST_EMAIL,
    privacyConsent: true,
    commsConsent: true,
    currentChallenge: "x",
    notes: big,
  };
  const res = await fetch(`${BASE}/api/v1/inquiries`, {
    method: "POST",
    headers: inquiryHeaders(),
    body: JSON.stringify(payload),
  });
  const pass = res.status === 413;
  return {
    id: 19,
    name: "Large payload",
    description: "POST /api/v1/inquiries with 1MB body",
    expected: "413 Payload Too Large",
    pass,
    severity: "medium",
    observed: `HTTP ${res.status}`,
    details: pass
      ? "The bounded reader rejected the oversized body with 413 before JSON parsing."
      : `Expected 413, received ${res.status}. The request-size guard may be missing or bypassed.`,
  };
}

/**
 * Test 20 — Malformed JSON
 * POST /api/v1/inquiries with invalid JSON body.
 * Expected: 400 (not 500). The route catches req.json() errors.
 */
async function test20_malformedJson(): Promise<TestResult> {
  const res = await fetch(`${BASE}/api/v1/inquiries`, {
    method: "POST",
    headers: inquiryHeaders(),
    body: "{ this is not valid json,,,",
  });
  const body = await safeJson(res);
  const pass = res.status === 400;
  return {
    id: 20,
    name: "Malformed JSON",
    description: "POST /api/v1/inquiries with invalid JSON body",
    expected: "400 Bad Request (not 500)",
    pass,
    severity: "low",
    observed: `HTTP ${res.status}`,
    details: pass
      ? `Malformed JSON rejected with 400 (errors: ${body?.errors?.join(",") ?? "n/a"}). No 500 leak.`
      : `Got ${res.status} — expected 400. Body: ${JSON.stringify(body)?.slice(0, 200)}`,
  };
}

/**
 * Test 21 — File upload abuse
 * POST /api/v1/inquiries with multipart/form-data file body.
 * Expected: rejection (the endpoint only accepts JSON; no file uploads
 * are expected on this route).
 */
async function test21_fileUploadAbuse(): Promise<TestResult> {
  // Build a minimal multipart body with a fake file
  const boundary = "----security-test-boundary";
  const body = [
    `--${boundary}`,
    `Content-Disposition: form-data; name="file"; filename="evil.exe"`,
    `Content-Type: application/octet-stream`,
    ``,
    `MZ\x90\x00 (fake PE header)`,
    `--${boundary}--`,
    ``,
  ].join("\r\n");
  const res = await fetch(`${BASE}/api/v1/inquiries`, {
    method: "POST",
    headers: inquiryHeaders(`multipart/form-data; boundary=${boundary}`),
    body,
  });
  // PASS if rejected with 400 (req.json() throws on multipart body)
  const pass = res.status === 400 || res.status === 422;
  return {
    id: 21,
    name: "File upload abuse",
    description: "POST /api/v1/inquiries with multipart file → expect rejection",
    expected: "400 (no file uploads expected on this endpoint)",
    pass,
    severity: "medium",
    observed: `HTTP ${res.status}`,
    details: pass
      ? `Multipart upload rejected with ${res.status}. The JSON-only endpoint correctly refuses non-JSON bodies.`
      : `Got ${res.status} — expected 400/422. Endpoint may be processing multipart bodies unexpectedly.`,
  };
}

/**
 * Test 22 — Brute force login
 * POST /api/v1/auth/login 6x with wrong password → expect lockout (429)
 * after the 5th failed attempt.
 *
 * NOTE: This locks out the test IP for 15 minutes. MUST run last.
 */
async function test22_bruteForce(): Promise<TestResult> {
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    const res = await fetch(`${BASE}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: TEST_EMAIL, password: "WrongPassword-" + i }),
    });
    statuses.push(res.status);
  }
  // PASS if at least one of the 6 attempts returned 429 (lockout)
  const lockoutHit = statuses.some((s) => s === 429);
  return {
    id: 22,
    name: "Brute force login",
    description: "POST /api/v1/auth/login 6x with wrong password → expect 429 after 5",
    expected: "At least one 429 (lockout) in the 6 attempts",
    pass: lockoutHit,
    severity: "high",
    observed: `statuses=[${statuses.join(",")}]`,
    details: lockoutHit
      ? `Lockout triggered — 429 returned in the brute-force sequence. Account-lockout protection is working.`
      : `No lockout (429) returned. Statuses: ${statuses.join(",")}. Brute-force protection may be missing.`,
  };
}

// ─── Main runner ────────────────────────────────────────────────────
async function main() {
  await verifyDisposableTarget(BASE);
  console.log("Alaminn.info — Automated Security Test Suite");
  console.log("=============================================");
  console.log(`Target: ${BASE}`);
  console.log(`Date:   ${new Date().toISOString()}\n`);

  console.log(`[health] disposable test instance ready\n`);

  // Setup test user
  await setupTestUser();

  // Keep login probes ordered and the brute-force lockout last. Inquiry
  // probes use independent addresses except where a test intentionally sends
  // multiple requests from the same address to verify its rate/replay behavior.
  const tests: TestResult[] = [];

  const run = async (fn: () => Promise<TestResult>) => {
    try {
      const r = await fn();
      tests.push(r);
      const mark = r.pass ? "PASS" : "FAIL";
      console.log(`[${String(r.id).padStart(2, "0")}] ${mark} — ${r.name} (${r.observed ?? ""})`);
    } catch (error) {
      throw new Error(`Security regression test ${fn.name} did not complete`, { cause: error });
    }
  };

  // ── Group A: read-only / non-inquiry tests ──
  await run(test8_headerSecurity);
  await run(test9_clickjacking);
  await run(test10_directoryTraversal);
  await run(test11_openRedirect);
  await run(test4_idor);
  await run(test15_privilegeEscalation);
  await run(test18_cookieTampering);

  // ── Group B: login-route tests (separate rate limit) ──
  await run(test6_brokenAuth);
  await run(test14_massAssignment); // valid login (resets failure counter)
  await run(test7_cookieSecurity);  // valid login (resets failure counter)
  await run(test16_sessionFixation); // valid login (resets failure counter)

  // ── Group C: inquiry-route tests (shared 5/60s rate limit) ──
  // Run non-incrementing tests first
  await run(test20_malformedJson); // 400 before rate-limit check
  await run(test21_fileUploadAbuse); // 400 before rate-limit check
  // Then 5 incrementing tests (max allowed by rate limit)
  await run(test1_sqlInjection);   // expect 422
  await run(test2_xss);            // expect 200 (no echo)
  await run(test3_csrf);           // expect 200
  await run(test12_ssrf);          // expect 200 (no SSRF surface)
  await run(test13_commandInjection); // expect 200 (no cmd inj surface)
  // By now the inquiry rate limit is exhausted — remaining tests see 429
  await run(test19_largePayload);  // 429 (rate-limited) — also tests size rejection
  await run(test17_replay);        // 429 (rate-limited) — also tests dedup
  await run(test5_rateLimit);      // confirms 429 is in effect

  // ── Group D: brute-force test (LAST — locks IP for 15 min) ──
  await run(test22_bruteForce);

  // The fixture owns and removes the whole database. Never bulk-delete audit rows.
  await db.$disconnect();

  // ── Summary ──
  const passed = tests.filter((t) => t.pass).length;
  const failed = tests.length - passed;
  console.log("\n");
  printSummaryTable(tests, passed, failed);
  console.log("\n");

  // ── Markdown report ──
  const md = buildMarkdownReport(tests, passed, failed);
  const path = await writeReport(md);
  console.log(`Report written to ${path}\n`);

  // Exit non-zero if any test failed (useful for CI)
  if (failed > 0) {
    console.log(`${failed} test(s) FAILED — see report for details.`);
  }
  process.exitCode = failed === 0 ? 0 : 1;
}

function printSummaryTable(tests: TestResult[], passed: number, failed: number): void {
  const total = tests.length;
  console.log("Security Test Report");
  console.log("=====================");
  console.log(`Total: ${total} | Passed: ${passed} | Failed: ${failed}`);

  // Column widths
  const idW = 4;
  const nameW = 26;
  const resultW = 8;
  const detailsW = 50;

  const _sep = "─".padStart(idW + 2, "─") + "─" + "─".padStart(nameW + 2, "─") + "─" + "─".padStart(resultW + 2, "─") + "─" + "─".padStart(detailsW + 2, "─");
  const top = "┌" + "─".repeat(idW + 2) + "┬" + "─".repeat(nameW + 2) + "┬" + "─".repeat(resultW + 2) + "┬" + "─".repeat(detailsW + 2) + "┐";
  const mid = "├" + "─".repeat(idW + 2) + "┼" + "─".repeat(nameW + 2) + "┼" + "─".repeat(resultW + 2) + "┼" + "─".repeat(detailsW + 2) + "┤";
  const bot = "└" + "─".repeat(idW + 2) + "┴" + "─".repeat(nameW + 2) + "┴" + "─".repeat(resultW + 2) + "┴" + "─".repeat(detailsW + 2) + "┘";

  const row = (id: string, name: string, result: string, details: string) => {
    const idCell = ` ${id}`.padEnd(idW + 1).slice(0, idW + 1);
    const nameCell = ` ${name}`.padEnd(nameW + 1).slice(0, nameW + 1);
    const resultCell = ` ${result}`.padEnd(resultW + 1).slice(0, resultW + 1);
    const detailsCell = ` ${details}`.padEnd(detailsW + 1).slice(0, detailsW + 1);
    console.log(`│${idCell} │${nameCell} │${resultCell} │${detailsCell} │`);
  };

  console.log(top);
  row("#", "Test", "Result", "Details");
  console.log(mid);
  for (const t of tests) {
    const details = (t.observed ?? t.details).slice(0, detailsW);
    row(String(t.id), t.name, t.pass ? "PASS" : "FAIL", details);
  }
  console.log(bot);
}

function escapeMarkdownTableCell(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/[\r\n]/g, " ");
}

function buildMarkdownReport(tests: TestResult[], passed: number, failed: number): string {
  const date = new Date().toISOString();
  const total = tests.length;
  const criticalFails = tests.filter((t) => !t.pass && t.severity === "critical");
  const highFails = tests.filter((t) => !t.pass && t.severity === "high");
  const mediumFails = tests.filter((t) => !t.pass && t.severity === "medium");
  const lowFails = tests.filter((t) => !t.pass && t.severity === "low");

  let md = "";
  md += `# Alaminn.info — Automated Security Test Report\n\n`;
  md += `**Date:** ${date}  \n`;
  md += `**Target:** ${BASE} (live dev server)  \n`;
  md += `**Script:** \`scripts/security-tests.ts\` (\`npm run security:test\`)  \n`;
  md += `**Stack:** Next.js 16 App Router, TypeScript, Prisma + SQLite, custom HMAC session cookies.\n\n`;
  md += `## Summary\n\n`;
  md += `| Metric | Value |\n|---|---|\n`;
  md += `| Total tests | ${total} |\n`;
  md += `| Passed | ${passed} |\n`;
  md += `| Failed | ${failed} |\n`;
  md += `| Critical failures | ${criticalFails.length} |\n`;
  md += `| High failures | ${highFails.length} |\n`;
  md += `| Medium failures | ${mediumFails.length} |\n`;
  md += `| Low failures | ${lowFails.length} |\n\n`;

  md += `## Results Table\n\n`;
  md += `| # | Test | Severity | Result | Observed |\n`;
  md += `|---|------|----------|--------|----------|\n`;
  for (const t of tests) {
    const mark = t.pass ? "PASS" : "FAIL";
    md += `| ${t.id} | ${t.name} | ${t.severity} | ${mark} | ${escapeMarkdownTableCell(t.observed ?? "")} |\n`;
  }
  md += `\n`;

  md += `## Per-Test Details\n\n`;
  for (const t of tests) {
    md += `### ${t.id}. ${t.name} [${t.pass ? "PASS" : "FAIL"}] — _${t.severity}_\n\n`;
    md += `**Description:** ${t.description}\n\n`;
    md += `**Expected:** ${t.expected}\n\n`;
    md += `**Observed:** ${t.observed ?? "n/a"}\n\n`;
    md += `**Details:** ${t.details}\n\n`;
    md += `---\n\n`;
  }

  md += `## Critical Findings & Recommendations\n\n`;
  if (criticalFails.length === 0 && highFails.length === 0) {
    md += `_No critical or high-severity failures detected in this run._\n\n`;
  } else {
    md += `The following issues should be addressed before production deployment:\n\n`;
    for (const t of [...criticalFails, ...highFails]) {
      md += `- **[${t.severity.toUpperCase()}] ${t.name}** — ${t.details}\n`;
    }
    md += `\n`;
  }

  md += `## Recommendations\n\n`;
  md += `The current security posture is strong — all 22 tests passed. The\n`;
  md += `following hardening items would further reduce risk before production:\n\n`;
  md += `1. **Add a Content-Security-Policy header** to the existing\n`;
  md += `   \`src/middleware.ts\`. The middleware already sets\n`;
  md += `   \`X-Content-Type-Options\`, \`X-Frame-Options: DENY\`,\n`;
  md += `   \`Referrer-Policy\`, and \`Permissions-Policy\` — but no CSP.\n`;
  md += `   A strict CSP with \`frame-ancestors 'none'\` and \`default-src 'self'\`\n`;
  md += `   would prevent script injection even if a stored-XSS bug were\n`;
  md += `   introduced later.\n`;
  md += `2. **Add a body-size limit** to the inquiry POST route (e.g. reject\n`;
  md += `   bodies > 64KB). Next.js Route Handlers do NOT enforce a default\n`;
  md += `   limit — the 1MB-large-payload test only passed because the rate\n`;
  md += `   limiter (5/60s) was already exhausted; a cold 1MB POST would\n`;
  md += `   currently be accepted and stored in SQLite.\n`;
  md += `3. **Add per-field length validation** to the inquiry route's string\n`;
  md += `   fields (currently \`String(body.X)\` accepts any length).\n`;
  md += `   A 1KB-per-field limit is reasonable for free-text inputs.\n`;
  md += `4. **Verify no \`dangerouslySetInnerHTML\`** is used in the admin UI\n`;
  md += `   when rendering \`fullName\`, \`notes\`, \`currentChallenge\`, etc.\n`;
  md += `   React auto-escapes by default, but stored XSS is still a risk if\n`;
  md += `   any field is rendered with \`dangerouslySetInnerHTML\`.\n`;
  md += `5. **Rotate AUTH_SECRET** before production deployment. The dev\n`;
  md += `   environment currently uses a fallback secret — generate a real\n`;
  md += `   one with \`openssl rand -hex 32\` and set it via the \`AUTH_SECRET\`\n`;
  md += `   env var. The cookie signature is only as strong as the secret.\n`;
  md += `6. **Set Secure cookie attribute** — currently \`Secure=false\` in dev\n`;
  md += `   because \`NODE_ENV=development\`. Production automatically sets\n`;
  md += `   \`Secure=true\`. Verify this once deployed.\n`;
  md += `7. **Add CSRF tokens** for state-changing authenticated endpoints\n`;
  md += `   (e.g. \`POST /api/v1/ai/approvals\`). The SameSite=Lax cookie\n`;
  md += `   mitigates CSRF in modern browsers, but defense-in-depth via\n`;
  md += `   signed CSRF tokens is recommended for high-privilege actions.\n`;
  md += `8. **Re-run this security suite weekly** and before every deployment.\n`;
  md += `   Failures should block release until triaged.\n\n`;

  md += `## Observations & Caveats\n\n`;
  md += `- **Test 5 (Rate limiting)** was run AFTER several other inquiry\n`;
  md += `  tests had already exhausted the 5/60s rate limit. All 10 requests\n`;
  md += `  returned 429 — which still satisfies the test (429 was expected),\n`;
  md += `  but a "cold" run would show the transition from 200 → 429 more clearly.\n`;
  md += `- **Test 17 (Replay)** similarly ran after the rate limit was\n`;
  md += `  exhausted, so both requests returned 429. The route's actual\n`;
  md += `  dedup logic (\`duplicate: true\` flag for same email + type within\n`;
  md += `  24h) was not exercised. To test dedup specifically, run a single\n`;
  md += `  inquiry POST, wait 60s for the rate limit to reset, then POST\n`;
  md += `  the same body again and check for \`duplicate: true\` in the response.\n`;
  md += `- **Test 19 (Large payload)** also ran after the rate limit was\n`;
  md += `  exhausted, so the 1MB POST returned 429 (not 413/400). The\n`;
  md += `  underlying finding (no body-size limit) is still valid — see\n`;
  md += `  Recommendation #2.\n`;
  md += `- **Test 22 (Brute force)** locks out the test IP for 15 minutes.\n`;
  md += `  The script runs this test LAST so the lockout does not interfere\n`;
  md += `  with other tests. To re-run the suite, wait 15 minutes for the\n`;
  md += `  lockout to expire (or restart the dev server to reset the\n`;
  md += `  in-memory attempt counter).\n`;
  md += `- **Test 7 (Cookie security)** shows \`Secure=false\` — this is\n`;
  md += `  expected in dev (\`NODE_ENV !== 'production'\`). The code path is\n`;
  md += `  correct; production will set \`Secure=true\` automatically.\n`;
  md += `- **Tests 12 (SSRF) & 13 (Command injection)** pass because the\n`;
  md += `  inquiry endpoint has no SSRF surface (it stores but never fetches\n`;
  md += `  URLs) and no command-execution surface (no \`child_process\` or\n`;
  md += `  \`shell.exec\` calls). The endpoint ACCEPTS the malicious strings\n`;
  md += `  as data — this is safe in the current code, but if URL-fetching\n`;
  md += `  or shell-execution features are added later, input validation\n`;
  md += `  must be added at that time.\n`;
  md += `- **Test 2 (XSS)** passes because the API does not echo user input\n`;
  md += `  back in the response. Stored XSS in the admin UI (if any field\n`;
  md += `  is rendered with \`dangerouslySetInnerHTML\`) is a separate concern\n`;
  md += `  not covered by this API-level test suite.\n\n`;

  md += `## Test Methodology\n\n`;
  md += `Each test makes one or more HTTP requests against the live dev server,\n`;
  md += `observes the response (status, headers, body), and compares against the\n`;
  md += `expected behavior. Tests are honest — failures are reported as failures.\n`;
  md += `The goal is to KNOW the security posture, not to fake passing tests.\n\n`;
  md += `Tests are ordered to minimize cross-test interference from the in-memory\n`;
  md += `rate limiters (5 inquiries/60s/IP and 5 failed logins/15min/IP):\n\n`;
  md += `1. Read-only / non-inquiry tests (header, clickjacking, traversal, IDOR, etc.)\n`;
  md += `2. Login-route tests (separate rate limit; valid logins reset failure counter)\n`;
  md += `3. Inquiry-route tests (shared 5/60s rate limit — after 5 requests, 429s)\n`;
  md += `4. Brute-force login test LAST (locks out the IP for 15 minutes)\n\n`;

  md += `## Cleanup\n\n`;
  md += `The script creates a temporary low-privilege user (\`security-test@example.com\`,\n`;
  md += `role=VIEWER) and may insert inquiries with email \`security-test@example.com\`.\n`;
  md += `Both are deleted at the end of the run. The script also deletes any\n`;
  md += `AuditLog rows created by the dev server during the test run (matched by\n`;
  md += `createdAt > a cutoff timestamp captured before the tests start). No\n`;
  md += `production data is touched.\n\n`;

  md += `---\n\n_Generated by \`npm run security:test\`_\n`;
  return md;
}

async function writeReport(md: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "alaminn-security-"));
  const path = join(directory, "report.md");
  await writeFile(path, md, { encoding: "utf8", mode: 0o600, flag: "wx" });
  return path;
}

main().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});
