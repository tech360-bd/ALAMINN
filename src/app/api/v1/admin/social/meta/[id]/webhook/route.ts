import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { fail, ok, writeAudit } from "@/lib/admin-api-server";
import { reconcileMetaAccountWebhook } from "@/lib/social/meta-setup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission(req, "social.accounts.manage");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  try {
    const result = await reconcileMetaAccountWebhook(id);
    await writeAudit(guard.session, result.ok ? "social_meta_webhook_reconciled" : "social_meta_webhook_reconcile_failed", "SocialAccount", id, {});
    if (!result.ok) return fail(result.message || "Meta webhook subscription could not be verified.", ["webhook_not_verified"], 502, { webhookVerified: false, retryable: true });
    return ok({ webhookVerified: true }, "Meta resource webhook subscription is reconciled; delivery has not been live-tested.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Meta webhook setup could not be retried.";
    await writeAudit(guard.session, "social_meta_webhook_reconcile_failed", "SocialAccount", id, {});
    return fail(message, ["webhook_retry_failed"], 400, { webhookVerified: false, retryable: true });
  }
}
