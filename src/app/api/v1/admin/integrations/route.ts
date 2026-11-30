import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { kitRead, kitAction, kitOk, kitError } from "@/lib/kits/api";
import { writeAudit } from "@/lib/admin-api-server";
import { INTEGRATIONS, INTEGRATION_BY_ID, INTEGRATION_CATEGORIES, isConnectable } from "@/lib/integrations/registry";
import { readConnectionPublic, saveConnection } from "@/lib/integrations/store";
import {
  assertIntegrationAllowedToEnable,
  ServiceReviewGateError,
  syncExistingServiceInventory,
} from "@/lib/service-reviews/service";
import { isGenuineBaselineIntegrationId } from "@/lib/service-reviews/baseline-manifest";

export const dynamic = "force-dynamic";

/** GET — registry + masked connection state + Service Review governance state. Requires integration_settings.view. */
export async function GET(req: NextRequest) {
  return kitRead(req, "integration_settings.view", async () => {
    await syncExistingServiceInventory();
    const [connections, reviews] = await Promise.all([
      Promise.all(INTEGRATIONS.filter((i) => isConnectable(i.mode)).map((i) => readConnectionPublic(i))),
      db.serviceReview.findMany({
        select: {
          id: true,
          slug: true,
          serviceKey: true,
          approvalStatus: true,
          lifecycleState: true,
          isExistingService: true,
        },
      }),
    ]);
    const byId = Object.fromEntries(connections.map((c) => [c.id, c]));
    const reviewByRegId = new Map<string, (typeof reviews)[number]>();
    for (const r of reviews) {
      if (r.serviceKey) reviewByRegId.set(r.serviceKey, r);
      reviewByRegId.set(r.slug, r);
    }

    return kitOk(
      {
        categories: INTEGRATION_CATEGORIES,
        integrations: INTEGRATIONS.map((i) => {
          const rev = reviewByRegId.get(i.id) ?? reviewByRegId.get(`integration-${i.id}`) ?? null;
          return {
            id: i.id,
            name: i.name,
            url: i.url,
            category: i.category,
            mode: i.mode,
            license: i.license,
            language: i.language,
            summary: i.summary,
            integrationNote: i.integrationNote,
            docsUrl: i.docsUrl ?? null,
            fields: (i.fields ?? []).map((f) => ({
              key: f.key,
              label: f.label,
              secret: !!f.secret,
              required: !!f.required,
              placeholder: f.placeholder ?? null,
            })),
            connection: byId[i.id] ?? null,
            governance: rev
              ? {
                  reviewId: rev.id,
                  approvalStatus: rev.approvalStatus,
                  lifecycleState: rev.lifecycleState,
                  isExistingLegacy: rev.isExistingService && isGenuineBaselineIntegrationId(i.id),
                }
              : null,
          };
        }),
      },
      "Integrations loaded.",
    );
  });
}

const saveSchema = z.object({
  id: z.string().min(1).max(80),
  enabled: z.boolean().optional(),
  values: z.record(z.string(), z.string().max(4000)).optional(),
});

/** PUT — save encrypted config / toggle with non-destructive Service Review gate. Requires integration_settings.update. */
export async function PUT(req: NextRequest) {
  return kitAction(req, "integration_settings.update", saveSchema, async (data, session) => {
    const def = INTEGRATION_BY_ID[data.id];
    if (!def) return kitError("Unknown integration.", 404);
    if (!isConnectable(def.mode)) return kitError("This integration is reference-only and cannot be configured.", 400);

    const currentConn = await readConnectionPublic(def);
    if (data.enabled === true || (data.enabled === undefined && currentConn.enabled)) {
      try {
        await assertIntegrationAllowedToEnable(data.id);
      } catch (err) {
        if (err instanceof ServiceReviewGateError) {
          return kitError(err.message, err.status);
        }
        throw err;
      }
    }

    await saveConnection(data.id, { enabled: data.enabled, values: data.values });
    await writeAudit(session, "integration.update", "Integration", data.id, {
      enabled: data.enabled,
      fields: Object.keys(data.values ?? {}),
    });
    return kitOk(await readConnectionPublic(def), "Integration saved.");
  });
}
