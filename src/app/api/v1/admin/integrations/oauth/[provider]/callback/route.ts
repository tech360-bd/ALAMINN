import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import { env } from "@/lib/env";
import { exchangeOAuthCode, oauthStateCookie, oauthStateCookieOptions, parseOAuthProvider, readOAuthState } from "@/lib/integrations/oauth-server";
import { recordMetaOAuthCallbackVerified } from "@/lib/integrations/meta-setup";

export const dynamic = "force-dynamic";

function resultUrl(result: "connected" | "denied" | "failed" | "invalid-state" | "login-required" | "owner-required") {
  const target = new URL("/admin/integrations", env().siteUrl);
  target.searchParams.set("oauth", result);
  return target;
}

/** OAuth callback bound to the initiating authenticated administrator and one-use signed state cookie. */
export async function GET(req: NextRequest, context: { params: Promise<{ provider: string }> }) {
  const { provider: rawProvider } = await context.params;
  const provider = parseOAuthProvider(rawProvider);
  if (!provider) return NextResponse.redirect(resultUrl("failed"));

  const guard = await requirePermission(req, "integration_settings.update");
  const cookieName = oauthStateCookie(provider);
  const cookieValue = req.cookies.get(cookieName)?.value;
  const clearCookie = (response: NextResponse) => response.cookies.set(cookieName, "", { ...oauthStateCookieOptions(provider), maxAge: 0 });
  if (guard.denied) return clearCookie(NextResponse.redirect(resultUrl("login-required")));
  if (guard.session.role !== "OWNER" && guard.session.role !== "SUPER_ADMIN") return clearCookie(NextResponse.redirect(resultUrl("owner-required")));

  const stateParam = req.nextUrl.searchParams.get("state") || "";
  const state = readOAuthState(cookieValue, provider, guard.session.userId);
  if (!state || !stateParam || stateParam !== state.nonce) {
    await writeAudit(guard.session, "integration.oauth.invalid_state", "OAuthProvider", provider, {});
    return clearCookie(NextResponse.redirect(resultUrl("invalid-state")));
  }

  if (req.nextUrl.searchParams.has("error")) {
    await writeAudit(guard.session, "integration.oauth.denied", "OAuthProvider", provider, {});
    return clearCookie(NextResponse.redirect(resultUrl("denied")));
  }

  const code = req.nextUrl.searchParams.get("code") || "";
  if (!code || code.length > 4096) {
    await writeAudit(guard.session, "integration.oauth.failed", "OAuthProvider", provider, { reason: "missing_or_invalid_code" });
    return clearCookie(NextResponse.redirect(resultUrl("failed")));
  }

  try {
    const connection = await exchangeOAuthCode(provider, code, state.verifier);
    if (provider === "meta") await recordMetaOAuthCallbackVerified();
    await writeAudit(guard.session, "integration.oauth.connected", "OAuthProvider", provider, {
      accountId: connection.accountId,
      grantedScopes: connection.grantedScopes,
    });
    return clearCookie(NextResponse.redirect(resultUrl("connected")));
  } catch {
    // Do not put provider responses, authorization codes or tokens in logs/URLs.
    await writeAudit(guard.session, "integration.oauth.failed", "OAuthProvider", provider, { reason: "exchange_or_profile_failed" });
    return clearCookie(NextResponse.redirect(resultUrl("failed")));
  }
}
