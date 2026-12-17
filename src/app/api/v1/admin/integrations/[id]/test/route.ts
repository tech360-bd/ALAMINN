import type { NextRequest } from "next/server";
import { z } from "zod";
import { kitAction, kitError, kitOk } from "@/lib/kits/api";
import { writeAudit, checkAdminRateLimit } from "@/lib/admin-api-server";
import { INTEGRATION_BY_ID, isConnectable } from "@/lib/integrations/registry";
import { readConnectionSecrets, recordTest } from "@/lib/integrations/store";
import { testIntegration } from "@/lib/integrations/connectors";
import { assertIntegrationAllowedToEnable, ServiceReviewGateError } from "@/lib/service-reviews/service";

export const dynamic = "force-dynamic";
const schema = z.object({}).passthrough();

/** POST — run a bounded live connection test using stored (decrypted) config. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return kitAction(req, "integration_settings.update", schema, async (_data, session) => {
    const def = INTEGRATION_BY_ID[id];
    if (!def) return kitError("Unknown integration.", 404);
    if (!isConnectable(def.mode)) return kitError("This integration has no runtime connector.", 400);
    if (!checkAdminRateLimit(`integration-test:${session.userId}`, 20).allowed) {
      return kitError("Too many tests. Please wait a minute.", 429);
    }

    // Enforce the exact same Service Review enablement policy used by PUT /api/v1/admin/integrations.
    try {
      await assertIntegrationAllowedToEnable(id);
    } catch (err) {
      if (err instanceof ServiceReviewGateError) {
        return kitError(err.message, err.status);
      }
      throw err;
    }

    const cfg = await readConnectionSecrets(id);
    const result = await testIntegration(def, cfg);
    await recordTest(id, result.ok, result.message);
    await writeAudit(session, "integration.test", "Integration", id, { ok: result.ok, status: result.status ?? null });
    return kitOk(result, result.message, 200);
  });
}
