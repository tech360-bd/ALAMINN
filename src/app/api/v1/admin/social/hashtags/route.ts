import type { NextRequest } from "next/server";
import { z } from "zod";
import { kitAction, kitError, kitOk } from "@/lib/kits/api";
import { HASHTAG_PLATFORMS, generateHashtags } from "@/lib/social/hashtags";

export const dynamic = "force-dynamic";

const schema = z.object({
  title: z.string().max(160).default(""),
  body: z.string().max(5000).default(""),
  platform: z.enum(HASHTAG_PLATFORMS),
  limit: z.number().int().min(1).max(30).optional(),
});

/**
 * POST /api/v1/admin/social/hashtags — hashtag suggestions from the words
 * in a draft post. Rule-based: no AI call, no trend data, nothing stored.
 */
export async function POST(req: NextRequest) {
  return kitAction(req, "social.view", schema, async (data) => {
    try {
      return kitOk(generateHashtags(data), "Hashtags generated.");
    } catch (e) {
      return kitError(
        e instanceof Error ? e.message : "Could not generate hashtags.",
        422,
      );
    }
  });
}
