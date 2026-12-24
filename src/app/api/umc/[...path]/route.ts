import { NextRequest, NextResponse } from "next/server";
import { isDevLoopbackHost, pinnedConfiguredRequest } from "@/lib/security/ssrf";
import { getSessionUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { SESSION_COOKIE } from "@/lib/auth/token";
import { SAFE_METHODS, verifySameOrigin } from "@/lib/security/csrf";

export const dynamic = "force-dynamic";
const UPSTREAM = process.env.UMC_SERVICE_URL ?? "http://127.0.0.1:3010";
const responseHeaders = { "Cache-Control": "no-store" };
const MAX_UPSTREAM_RESPONSE_BYTES = 10 * 1024 * 1024;

/**
 * UMC receives the raw staff session cookie, so the upstream must be a
 * trusted local service (or an explicitly allowlisted HTTPS origin with
 * `UMC_ALLOW_REMOTE_UPSTREAM=1`). Fail closed otherwise.
 */
export function validateUpstreamUrl(raw = UPSTREAM): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Invalid UMC_SERVICE_URL");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  const isLoopback = isDevLoopbackHost(host);
  if (!isLoopback && process.env.UMC_ALLOW_REMOTE_UPSTREAM !== "1") {
    throw new Error("UMC_SERVICE_URL must target a loopback service unless UMC_ALLOW_REMOTE_UPSTREAM=1");
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new Error("UMC_SERVICE_URL must not embed credentials or a fragment");
  }
  if (!isLoopback && parsed.protocol !== "https:") {
    throw new Error("Remote UMC_SERVICE_URL must use HTTPS");
  }
  if (isLoopback && parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Loopback UMC_SERVICE_URL must use http:// or https://");
  }
  return raw;
}

async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401, headers: responseHeaders });
  if (!can(session.role, "umc.use")) return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: responseHeaders });
  const credential = req.cookies.get(SESSION_COOKIE)?.value;
  if (!credential) {
    return NextResponse.json(
      { error: "Messaging service requires an active staff session cookie" },
      { status: 403, headers: responseHeaders },
    );
  }

  const { path } = await ctx.params;
  if (!path?.every((part) => /^[a-zA-Z0-9_-]{1,191}$/.test(part))) {
    return NextResponse.json({ error: "Invalid messaging route" }, { status: 400, headers: responseHeaders });
  }
  const method = req.method.toUpperCase();
  const isSafe = SAFE_METHODS.has(method);
  // Staff session cookie + mutation: require same-origin evidence.
  if (!isSafe && !verifySameOrigin(req.headers, { requestUrl: req.nextUrl, strict: true }).ok) {
    return NextResponse.json({ error: "Cross-site request rejected" }, { status: 403, headers: responseHeaders });
  }
  const query = new URLSearchParams(req.nextUrl.search);
  query.delete("XTransformPort");
  try {
    let body: Buffer | undefined;
    if (!isSafe && req.body) {
      const chunks: Uint8Array[] = [];
      const reader = req.body.getReader();
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 2_200_000) {
          await reader.cancel();
          return NextResponse.json({ error: "Request too large" }, { status: 413, headers: responseHeaders });
        }
        chunks.push(value);
      }
      body = Buffer.concat(chunks);
    }
    // Validate the configured upstream on each request: it carries the raw
    // staff session cookie, so DNS pinning on the actual connection and a
    // trusted-origin check are required before forwarding.
    const upstreamBase = validateUpstreamUrl();
    const upstream = new URL(`/api/umc/${path.join("/")}`, upstreamBase);
    upstream.search = query.toString();
    const upstreamHeaders: Record<string, string> = {
      cookie: `${SESSION_COOKIE}=${credential}`,
    };
    const reqContentType = req.headers.get("content-type");
    if (reqContentType) upstreamHeaders["content-type"] = reqContentType;
    else if (!isSafe) upstreamHeaders["content-type"] = "application/json";

    const result = await pinnedConfiguredRequest(upstream.toString(), {
      method,
      // Forward raw bytes so binary/multipart payloads are preserved verbatim.
      body: isSafe || !body ? undefined : body,
      headers: upstreamHeaders,
      timeoutMs: 30_000,
      allowLocalInProd: true,
      rejectRedirects: true,
      maxResponseBytes: MAX_UPSTREAM_RESPONSE_BYTES,
    });
    const outHeaders = new Headers(responseHeaders);
    if (result.contentType) outHeaders.set("content-type", result.contentType);
    const nullBodyStatus = result.status === 204 || result.status === 205 || result.status === 304;
    if (nullBodyStatus) {
      return new NextResponse(null, { status: result.status, headers: outHeaders });
    }
    return new NextResponse(new Uint8Array(result.body), { status: result.status, headers: outHeaders });
  } catch (error) {
    const tooLarge =
      error instanceof Error && "code" in error && error.code === "RESPONSE_TOO_LARGE";
    return NextResponse.json(
      { error: tooLarge ? "Messaging service response too large" : "Messaging service unreachable" },
      { status: 502, headers: responseHeaders },
    );
  }
}

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
