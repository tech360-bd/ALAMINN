import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { kitAction, kitError } from "@/lib/kits/api";
import { writeAudit } from "@/lib/admin-api-server";
import { disconnectOAuth, parseOAuthProvider } from "@/lib/integrations/oauth-server";

export const dynamic = "force-dynamic";

/** Remove local encrypted OAuth credentials; provider-side revocation is not implied. */
export async function DELETE(req: NextRequest, context: { params: Promise<{ provider: string }> }) {
  const { provider: rawProvider } = await context.params;
  const provider = parseOAuthProvider(rawProvider);
  if (!provider) return kitError("Unknown OAuth provider.", 404);
  return kitAction(req, "integration_settings.update", z.object({}), async (_input, session) => {
    if (session.role !== "OWNER" && session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may remove a global provider account.", 403);
    try {
      await disconnectOAuth(provider);
      await writeAudit(session, "integration.oauth.disconnected", "OAuthProvider", provider, { localCredentialsDeleted: true, providerRevocationRequested: false });
      return NextResponse.json({ success: true, data: null, message: "Local connection credentials removed. Revoke access in the provider account settings if you also want to invalidate the provider grant.", meta: {}, errors: [] }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return kitError("Could not remove the local OAuth connection.", 500);
    }
  });
}
