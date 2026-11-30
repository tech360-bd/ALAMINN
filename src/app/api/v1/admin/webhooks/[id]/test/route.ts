import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, writeAudit, checkAdminRateLimit } from "@/lib/admin-api-server";
import { deliverSingleWebhookTest } from "@/lib/api-platform/webhooks";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/admin/webhooks/[id]/test — deliver a synthetic test event
 * EXCLUSIVELY to endpoint `[id]` (never broadcasting to other active endpoints).
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission(req, "integration_settings.update");
  if (guard.denied) return guard.response;
  if (!checkAdminRateLimit(`webhook-test:${guard.session.userId}`, 10).allowed) {
    return fail("Too many test deliveries. Wait a minute.", ["rate_limited"], 429);
  }
  const { id } = await ctx.params;
  const endpoint = await db.webhookEndpoint.findUnique({ where: { id } });
  if (!endpoint) return fail("Webhook endpoint not found.", ["not_found"], 404);

  const testOutcome = await deliverSingleWebhookTest(endpoint);
  await writeAudit(guard.session, "webhook.test", "WebhookEndpoint", id, {
    ok: testOutcome.ok,
    attempts: testOutcome.attempts,
  });

  const delivery = testOutcome.deliveryId
    ? await db.webhookDelivery.findUnique({ where: { id: testOutcome.deliveryId } })
    : await db.webhookDelivery.findFirst({
        where: { endpointId: id },
        orderBy: { createdAt: "desc" },
      });

  return ok(
    {
      event: testOutcome.event,
      endpoints: 1,
      delivered: testOutcome.ok ? 1 : 0,
      failed: testOutcome.ok ? 0 : 1,
      lastDelivery: delivery,
    },
    testOutcome.ok
      ? "Test event delivered successfully to this endpoint."
      : "Test delivery failed — check the recorded lastError and endpoint URL.",
  );
}
