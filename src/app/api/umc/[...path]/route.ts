import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { SESSION_COOKIE } from "@/lib/auth/token";
import { SAFE_METHODS, verifySameOrigin } from "@/lib/security/csrf";

export const dynamic = "force-dynamic";
const UPSTREAM = process.env.UMC_SERVICE_URL ?? "http://127.0.0.1:3010";
const responseHeaders = { "Cache-Control": "no-store" };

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
    const upstream = new URL(`/api/umc/${path.join("/")}`, UPSTREAM);
    upstream.search = query.toString();
    const upstreamHeaders: Record<string, string> = {
      cookie: `${SESSION_COOKIE}=${credential}`,
    };
    const reqContentType = req.headers.get("content-type");
    if (reqContentType) upstreamHeaders["content-type"] = reqContentType;
    else if (!isSafe) upstreamHeaders["content-type"] = "application/json";

    const result = await fetch(upstream, {
      method,
      // Forward raw bytes so binary/multipart payloads are preserved verbatim.
      body: isSafe || !body ? undefined : new Uint8Array(body),
      headers: upstreamHeaders,
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    const outHeaders = new Headers(responseHeaders);
    const upstreamType = result.headers.get("content-type");
    if (upstreamType) outHeaders.set("content-type", upstreamType);
    const nullBodyStatus = result.status === 204 || result.status === 205 || result.status === 304;
    return new NextResponse(nullBodyStatus ? null : result.body, { status: result.status, headers: outHeaders });
  } catch {
    return NextResponse.json({ error: "Messaging service unreachable" }, { status: 502, headers: responseHeaders });
  }
}

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
