import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { ok, fail, pagination, readJson } from "@/lib/admin-api-server";
import {
  APPROVAL_STATUSES,
  CATEGORY_LABELS,
  LIFECYCLE_STATES,
  SERVICE_REVIEW_CATEGORIES,
  ServiceReviewInputSchema,
} from "@/lib/service-reviews/constants";
import {
  computeServiceReviewReminders,
  createServiceReviewProposal,
  serializeServiceReview,
  ServiceReviewGateError,
  syncExistingServiceInventory,
} from "@/lib/service-reviews/service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "service_reviews.view");
  if (guard.denied) return guard.response;

  await syncExistingServiceInventory();

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim();
  const category = (url.searchParams.get("category") || "").trim();
  const approvalStatus = (url.searchParams.get("approvalStatus") || "").trim();
  const lifecycleState = (url.searchParams.get("lifecycleState") || "").trim();
  const pricingModel = (url.searchParams.get("pricingModel") || "").trim();
  const originFilter = (url.searchParams.get("origin") || "").trim();
  const { skip, take, page, pageSize } = pagination(req);

  const where: Record<string, unknown> = {};
  if (q) {
    where.OR = [
      { serviceName: { contains: q } },
      { providerIdentity: { contains: q } },
      { intendedUse: { contains: q } },
      { capabilities: { contains: q } },
      { slug: { contains: q } },
    ];
  }
  if (category && category !== "all") where.category = category;
  if (approvalStatus && approvalStatus !== "all") where.approvalStatus = approvalStatus;
  if (lifecycleState && lifecycleState !== "all") where.lifecycleState = lifecycleState;
  if (pricingModel && pricingModel !== "all") where.pricingSummary = pricingModel;
  if (originFilter === "legacy") where.isExistingService = true;
  if (originFilter === "proposed") where.isExistingService = false;

  const [rawItems, total, statusGroups, reminders] = await Promise.all([
    db.serviceReview.findMany({
      where,
      orderBy: [{ isExistingService: "asc" }, { updatedAt: "desc" }],
      skip,
      take,
      include: {
        _count: { select: { events: true } },
      },
    }),
    db.serviceReview.count({ where }),
    db.serviceReview.groupBy({
      by: ["approvalStatus"],
      _count: { _all: true },
    }),
    computeServiceReviewReminders(),
  ]);

  const countsByStatus: Record<string, number> = {};
  for (const row of statusGroups) {
    countsByStatus[row.approvalStatus] = row._count._all;
  }

  return ok(
    {
      items: rawItems.map((r) => serializeServiceReview(r)),
      reminders,
      countsByStatus,
      categories: SERVICE_REVIEW_CATEGORIES.map((id) => ({ id, label: CATEGORY_LABELS[id] })),
      approvalStatuses: APPROVAL_STATUSES,
      lifecycleStates: LIFECYCLE_STATES,
      permissions: {
        canPropose: hasPermission(guard.session.role, "service_reviews.create"),
        canManage: hasPermission(guard.session.role, "service_reviews.review"),
        canApprove: hasPermission(guard.session.role, "service_reviews.approve"),
        isOwner: hasPermission(guard.session.role, "service_reviews.owner_decide"),
      },
    },
    "Service reviews loaded.",
    { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  );
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "service_reviews.create");
  if (guard.denied) return guard.response;

  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.", ["invalid_json"], 400);

  const parsed = ServiceReviewInputSchema.safeParse(body);
  if (!parsed.success) {
    return fail(
      "Validation failed for service review proposal.",
      parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`),
      400,
    );
  }

  try {
    const created = await createServiceReviewProposal(parsed.data, {
      userId: guard.session.userId,
      name: guard.session.name,
      email: guard.session.email,
      role: guard.session.role,
    });
    return ok(created, "Service review proposal created.", {}, 201);
  } catch (err) {
    if (err instanceof ServiceReviewGateError) {
      return fail(err.message, [err.code], err.status);
    }
    return fail(err instanceof Error ? err.message : "Failed to create service review.", ["validation_error"], 400);
  }
}
