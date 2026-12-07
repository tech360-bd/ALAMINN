import type { NextRequest } from "next/server";
import { z } from "zod";
import { kitAction, kitError, kitOk } from "@/lib/kits/api";
import { UtmError, buildUtmUrl } from "@/lib/seo/utm-builder";

export const dynamic = "force-dynamic";

const schema = z.object({
  url: z.string().max(500),
  source: z.string().max(120),
  medium: z.string().max(120),
  campaign: z.string().max(120),
  content: z.string().max(120).optional(),
  term: z.string().max(120).optional(),
});

/**
 * POST /api/v1/admin/seo/utm — build a campaign link for a page on this
 * site. Normalises the values and replaces any UTM parameters already on
 * the URL. Nothing is stored.
 */
export async function POST(req: NextRequest) {
  return kitAction(req, "articles.view", schema, async (data) => {
    try {
      return kitOk(buildUtmUrl(data), "Campaign link built.");
    } catch (e) {
      if (e instanceof UtmError) return kitError(e.message, 422);
      return kitError("Could not build the campaign link.", 500);
    }
  });
}
