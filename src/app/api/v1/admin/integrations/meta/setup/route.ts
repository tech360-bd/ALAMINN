import type { NextRequest } from "next/server";
import { z } from "zod";
import { kitAction, kitError, kitOk, kitRead } from "@/lib/kits/api";
import { writeAudit } from "@/lib/admin-api-server";
import { OAUTH_PROVIDER_BY_ID } from "@/lib/integrations/oauth-catalog";
import { OAUTH_PROVIDER_TO_REVIEW_ID } from "@/lib/integrations/oauth-review";
import { getMetaSetupSnapshot, saveMetaSetup } from "@/lib/integrations/meta-setup";
import { getOAuthConnectionState } from "@/lib/integrations/oauth-server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { PRODUCTION_ALLOWED_STATUSES, STAGING_ALLOWED_STATUSES, type ApprovalStatus } from "@/lib/service-reviews/constants";

export const dynamic = "force-dynamic";

function isOwner(session: { role: string }) { return session.role === "OWNER" || session.role === "SUPER_ADMIN"; }

export async function GET(req: NextRequest) {
  return kitRead(req, "integration_settings.view", async (session) => {
    if (!isOwner(session)) return kitError("Only the Owner or Super Admin may view Meta setup and account details.", 403);
    const [setup, oauth, reviewRows] = await Promise.all([
      getMetaSetupSnapshot(),
      getOAuthConnectionState(OAUTH_PROVIDER_BY_ID.meta),
      db.serviceReview.findMany({ where: { OR: [{ serviceKey: OAUTH_PROVIDER_TO_REVIEW_ID.meta }, { slug: OAUTH_PROVIDER_TO_REVIEW_ID.meta }, { slug: `integration-${OAUTH_PROVIDER_TO_REVIEW_ID.meta}` }] }, select: { id: true, serviceKey: true, slug: true, approvalStatus: true, lifecycleState: true } }),
    ]);
    const review = reviewRows.find((row) => row.serviceKey === OAUTH_PROVIDER_TO_REVIEW_ID.meta) ?? reviewRows[0];
    const blocked = !review || ["rejected", "suspended", "retired"].includes(review.approvalStatus) || ["paused_disabled", "retired_disconnected"].includes(review.lifecycleState);
    const allowed = env().isProd ? PRODUCTION_ALLOWED_STATUSES : STAGING_ALLOWED_STATUSES;
    return kitOk({
      setup,
      oauth: { connected: oauth.connected, reauthorizeRequired: oauth.reauthorizeRequired, accountId: oauth.accountId, accountName: oauth.accountName, expiresAt: oauth.expiresAt, grantedScopes: oauth.grantedScopes },
      permissionProfile: [...OAUTH_PROVIDER_BY_ID.meta.scopes],
      governance: { reviewId: OAUTH_PROVIDER_TO_REVIEW_ID.meta, status: review?.approvalStatus ?? "review_required", approved: !blocked && allowed.has(review?.approvalStatus as ApprovalStatus) },
    }, "Meta setup status loaded.");
  });
}

const checklistSchema = z.object({
  appCreated: z.boolean().optional(),
  productsConfigured: z.boolean().optional(),
  redirectUriAllowlisted: z.boolean().optional(),
  pageWebhookConfigured: z.boolean().optional(),
  instagramWebhookConfigured: z.boolean().optional(),
}).strict();
const writeSchema = z.object({
  appId: z.string().max(32).optional(),
  appSecret: z.string().max(512).optional(),
  webhookVerifyToken: z.string().max(256).optional(),
  checklist: checklistSchema.optional(),
  approvalStatus: z.enum(["unknown", "pending", "approved", "rejected", "not_applicable"]).optional(),
  businessVerificationStatus: z.enum(["unknown", "pending", "verified", "rejected", "not_required"]).optional(),
  sandboxResourceIds: z.array(z.string().max(80)).max(20).optional(),
  sandboxAttested: z.boolean().optional(),
}).strict();

export async function PUT(req: NextRequest) {
  return kitAction(req, "integration_settings.update", writeSchema, async (input, session) => {
    if (!isOwner(session)) return kitError("Only the Owner or Super Admin may configure Meta.", 403);
    const changedFields = await saveMetaSetup(input);
    await writeAudit(session, "integration.meta_setup.updated", "MetaSetup", "meta", {
      fields: changedFields,
      checklist: input.checklist,
      approvalStatus: input.approvalStatus,
      businessVerificationStatus: input.businessVerificationStatus,
      sandboxResourceCount: input.sandboxResourceIds?.length,
    });
    return kitOk(await getMetaSetupSnapshot(), "Meta setup saved. Secret values were encrypted and will not be returned.");
  });
}
