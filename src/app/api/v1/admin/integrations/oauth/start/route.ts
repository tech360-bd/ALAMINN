import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { kitAction, kitError } from "@/lib/kits/api";
import { beginOAuth, parseOAuthProvider } from "@/lib/integrations/oauth-server";
import { writeAudit } from "@/lib/admin-api-server";
import { assertIntegrationAllowedToEnable, ServiceReviewGateError } from "@/lib/service-reviews/service";
import { OAUTH_PROVIDER_TO_REVIEW_ID } from "@/lib/integrations/oauth-review";

export const dynamic = "force-dynamic";
const schema = z.object({ provider: z.string().min(1).max(30) });

/** Begin a fixed-origin OAuth consent flow; provider endpoints are never request-controlled. */
export async function POST(req: NextRequest) {
  return kitAction(req, "integration_settings.update", schema, async ({ provider: rawProvider }, session) => {
    if (session.role !== "OWNER" && session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may authorize a global provider account.", 403);
    const provider = parseOAuthProvider(rawProvider);
    if (!provider) return kitError("Unknown OAuth provider.", 404);
    try {
      await assertIntegrationAllowedToEnable(OAUTH_PROVIDER_TO_REVIEW_ID[provider]);
    } catch (error) {
      if (error instanceof ServiceReviewGateError) return kitError(error.message, error.status);
      throw error;
    }
    const flow = await beginOAuth(provider, session.userId);
    const response = NextResponse.json({ success: true, data: { authorizationUrl: flow.authorizationUrl }, message: "Redirecting to the provider for account consent.", meta: {}, errors: [] }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(flow.cookieName, flow.stateCookieValue, flow.cookieOptions);
    await writeAudit(session, "integration.oauth.start", "OAuthProvider", provider, { scopes: new URL(flow.authorizationUrl).searchParams.get("scope") });
    return response;
  });
}
