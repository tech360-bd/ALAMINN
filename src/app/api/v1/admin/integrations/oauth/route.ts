import type { NextRequest } from "next/server";
import { kitError, kitOk } from "@/lib/kits/api";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { getOAuthConnectionState, getOAuthSetupStatus } from "@/lib/integrations/oauth-server";
import { OAUTH_PROVIDERS } from "@/lib/integrations/oauth-catalog";
import { OAUTH_PROVIDER_TO_REVIEW_ID } from "@/lib/integrations/oauth-review";
import { isGenuineBaselineIntegrationId } from "@/lib/service-reviews/baseline-manifest";
import { PRODUCTION_ALLOWED_STATUSES, STAGING_ALLOWED_STATUSES, type ApprovalStatus } from "@/lib/service-reviews/constants";
import { syncExistingServiceInventory } from "@/lib/service-reviews/service";

export const dynamic = "force-dynamic";

/** OAuth readiness and connection metadata only. Never returns tokens or secrets. */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "integration_settings.view");
  if (guard.denied) return guard.response;
  if (guard.session.role !== "OWNER" && guard.session.role !== "SUPER_ADMIN") return kitError("Only the Owner or Super Admin may view connected account details.", 403);
  try {
    await syncExistingServiceInventory();
    const setup = await getOAuthSetupStatus();
    const reviewIds = OAUTH_PROVIDERS.map((provider) => OAUTH_PROVIDER_TO_REVIEW_ID[provider.id]);
    const reviews = await db.serviceReview.findMany({
      where: { OR: reviewIds.flatMap((id) => [{ serviceKey: id }, { slug: id }, { slug: `integration-${id}` }]) },
      select: { id: true, serviceKey: true, slug: true, approvalStatus: true, lifecycleState: true, isExistingService: true },
    });
    const connections = await Promise.all(OAUTH_PROVIDERS.map(async (provider) => ({
      ...await getOAuthConnectionState(provider),
      id: provider.id,
    })));
    const byId = new Map(connections.map((connection) => [connection.id, connection]));
    return kitOk({ providers: setup.map((provider) => {
      const reviewId = OAUTH_PROVIDER_TO_REVIEW_ID[provider.id as keyof typeof OAUTH_PROVIDER_TO_REVIEW_ID];
      const review = reviews.find((item) => item.serviceKey === reviewId) ?? reviews.find((item) => item.slug === reviewId || item.slug === `integration-${reviewId}`);
      const trustedBaseline = Boolean(review?.isExistingService && isGenuineBaselineIntegrationId(review.serviceKey));
      const blocked = !review || ["rejected", "suspended", "retired"].includes(review.approvalStatus) || ["paused_disabled", "retired_disconnected"].includes(review.lifecycleState);
      const allowedStatuses = env().isProd ? PRODUCTION_ALLOWED_STATUSES : STAGING_ALLOWED_STATUSES;
      const governanceAllowed = !blocked && (trustedBaseline || allowedStatuses.has(review.approvalStatus as ApprovalStatus));
      return {
        ...provider,
        governance: { approved: governanceAllowed, approvalStatus: review?.approvalStatus ?? "review_required", lifecycleState: review?.lifecycleState ?? "proposed" },
        connection: byId.get(provider.id) ?? null,
      };
    }) }, "OAuth setup status loaded.");
  } catch {
    return kitError("Could not load OAuth setup status.", 500);
  }
}
