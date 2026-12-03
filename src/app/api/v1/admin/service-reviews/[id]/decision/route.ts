import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson } from "@/lib/admin-api-server";
import { ServiceReviewDecisionSchema } from "@/lib/service-reviews/constants";
import {
  decideServiceReview,
  ServiceReviewGateError,
} from "@/lib/service-reviews/service";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "service_reviews.view");
  if (guard.denied) return guard.response;

  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.", ["invalid_json"], 400);

  const parsed = ServiceReviewDecisionSchema.safeParse(body);
  if (!parsed.success) {
    return fail(
      "Invalid decision payload.",
      parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`),
      400,
    );
  }

  try {
    const updated = await decideServiceReview(id, parsed.data, {
      userId: guard.session.userId,
      name: guard.session.name,
      email: guard.session.email,
      role: guard.session.role,
    });
    return ok(updated, `Service review action "${parsed.data.action}" recorded.`);
  } catch (err) {
    if (err instanceof ServiceReviewGateError) {
      return fail(err.message, [err.code], err.status);
    }
    return fail("Decision failed.", [serverErrorId(err, "v1/admin/service-reviews/[id]/decision")], 500);
  }
}
