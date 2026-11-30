import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { kitAction, kitError, kitOk } from "@/lib/kits/api";
import { writeAudit, checkAdminRateLimit } from "@/lib/admin-api-server";
import { INTEGRATION_BY_ID, isConnectable } from "@/lib/integrations/registry";
import { readConnectionSecrets, recordTest } from "@/lib/integrations/store";
import { testIntegration } from "@/lib/integrations/connectors";

export const dynamic = "force-dynamic";
const schema = z.object({}).passthrough();

/** POST — run a bounded live connection test using stored (decrypted) config. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return kitAction(req, "integration_settings.update", schema, async (_data, session) => {
    const def = INTEGRATION_BY_ID[id];
    if (!def) return kitError("Unknown integration.", 404);
    if (!isConnectable(def.mode)) return kitError("This integration has no runtime connector.", 400);
    if (!checkAdminRateLimit(`integration-test:${session.userId}`, 20).allowed) return kitError("Too many tests. Please wait a minute.", 429);

    const blockedReview = await db.serviceReview.findFirst({
      where: {
        OR: [{ serviceKey: id }, { slug: id }, { slug: `integration-${id}` }],
        AND: [
          {
            OR: [
              { approvalStatus: { in: ["rejected", "suspended", "retired"] } },
              { lifecycleState: { in: ["paused_disabled", "retired_disconnected"] } },
            ],
          },
        ],
      },
      select: { serviceName: true, approvalStatus: true },
    });
    if (blockedReview) {
      return kitError(
        `Service "${blockedReview.serviceName}" is ${blockedReview.approvalStatus} in the Service Review Center and cannot contact external endpoints.`,
        403,
      );
    }

    const cfg = await readConnectionSecrets(id);
    const result = await testIntegration(def, cfg);
    await recordTest(id, result.ok, result.message);
    await writeAudit(session, "integration.test", "Integration", id, { ok: result.ok, status: result.status ?? null });
    return kitOk(result, result.message, result.ok ? 200 : 200);
  });
}
