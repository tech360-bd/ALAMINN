import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import {
  ServiceReviewInputSchema,
  validateEnvVarNamesOnly,
} from "@/lib/service-reviews/constants";
import { serializeServiceReview } from "@/lib/service-reviews/service";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "service_reviews.view");
  if (guard.denied) return guard.response;

  const { id } = await ctx.params;
  const item = await db.serviceReview.findUnique({
    where: { id },
    include: {
      events: { orderBy: { createdAt: "desc" }, take: 100 },
    },
  });
  if (!item) return fail("Service review not found.", ["not_found"], 404);
  return ok(serializeServiceReview(item), "Service review detail loaded.");
}

export async function PUT(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "service_reviews.review");
  if (guard.denied) return guard.response;

  const { id } = await ctx.params;
  const existing = await db.serviceReview.findUnique({ where: { id } });
  if (!existing) return fail("Service review not found.", ["not_found"], 404);

  const body = await readJson(req);
  if (!body || typeof body !== "object") return fail("Invalid JSON body.", ["invalid_json"], 400);

  const partialSchema = ServiceReviewInputSchema.partial();
  const parsed = partialSchema.safeParse(body);
  if (!parsed.success) {
    return fail(
      "Validation failed.",
      parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`),
      400,
    );
  }

  let normalizedEnvVars: string | null | undefined;
  try {
    if (parsed.data.requiredEnvVars !== undefined) {
      normalizedEnvVars = validateEnvVarNamesOnly(parsed.data.requiredEnvVars);
    }
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Invalid requiredEnvVars.", ["secret_in_env_list"], 400);
  }

  const d = parsed.data;
  const data: Record<string, unknown> = {};
  if (d.serviceName !== undefined) data.serviceName = d.serviceName;
  if (d.vendorName !== undefined) data.providerIdentity = d.vendorName || existing.providerIdentity;
  if (d.category !== undefined) data.category = d.category;
  if (d.subcategory !== undefined) data.providerOwnership = d.subcategory || existing.providerOwnership;
  if (d.purpose !== undefined) data.intendedUse = d.purpose;
  if (d.featuresAffected !== undefined) data.capabilities = d.featuresAffected;
  if (d.officialWebsiteUrl !== undefined) data.officialWebsite = d.officialWebsiteUrl || existing.officialWebsite;
  if (d.docsUrl !== undefined) data.docsUrl = d.docsUrl || null;
  if (d.pricingModel !== undefined) data.pricingSummary = d.pricingModel;
  if (d.dataSentToVendor !== undefined) data.dataProcessed = d.dataSentToVendor;
  if (d.securityReviewSummary !== undefined) data.securityArchitecture = d.securityReviewSummary || "";
  if (d.fallbackDegradedMode !== undefined) data.reliabilityRequirements = d.fallbackDegradedMode || "";
  if (d.disableDisconnectProcedure !== undefined) data.exitMigrationPlan = d.disableDisconnectProcedure || "";
  if (d.lifecycleState !== undefined) data.lifecycleState = d.lifecycleState;
  if (normalizedEnvVars !== undefined) data.authRequirements = normalizedEnvVars ?? "";
  if (d.nextReviewDate !== undefined) {
    data.nextReviewDueAt = d.nextReviewDate ? new Date(d.nextReviewDate) : null;
  }

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.serviceReview.update({
      where: { id },
      data,
    });
    await tx.serviceReviewEvent.create({
      data: {
        serviceReviewId: id,
        actorUserId: guard.session.userId,
        actorRole: guard.session.role,
        actorType: "human",
        action: "updated",
        fromApprovalStatus: existing.approvalStatus,
        toApprovalStatus: row.approvalStatus,
        fromLifecycle: existing.lifecycleState,
        toLifecycle: row.lifecycleState,
        notes: `Updated fields: ${Object.keys(data).join(", ") || "none"}`,
      },
    });
    return row;
  });

  await writeAudit(guard.session, "service_review.update", "ServiceReview", id, {
    fields: Object.keys(data),
  });

  return ok(serializeServiceReview(updated), "Service review updated.");
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "service_reviews.approve");
  if (guard.denied) return guard.response;

  const { id } = await ctx.params;
  const existing = await db.serviceReview.findUnique({ where: { id } });
  if (!existing) return fail("Service review not found.", ["not_found"], 404);

  if (existing.isExistingService || existing.approvalStatus !== "draft") {
    return fail(
      "Only unsubmitted draft proposals can be deleted; retire or suspend reviewed/legacy services so audit history is preserved.",
      ["immutable_review_history"],
      409,
    );
  }

  await db.serviceReview.delete({ where: { id } });
  await writeAudit(guard.session, "service_review.delete", "ServiceReview", id, {
    slug: existing.slug,
  });
  return ok({ id }, "Draft service review deleted.");
}
