import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { ok, writeAudit } from "@/lib/admin-api-server";
import {
  computeServiceReviewReminders,
  syncExistingServiceInventory,
} from "@/lib/service-reviews/service";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "service_reviews.review");
  if (guard.denied) return guard.response;

  const synced = await syncExistingServiceInventory(true);
  const reminders = await computeServiceReviewReminders();
  await writeAudit(guard.session, "service_review.sync_inventory", "ServiceReview", undefined, {
    created: synced.created,
    total: synced.total,
    reminderCount: reminders.length,
  });

  return ok(
    { ...synced, reminderCount: reminders.length, reminders },
    "Service inventory synchronized non-destructively.",
  );
}
