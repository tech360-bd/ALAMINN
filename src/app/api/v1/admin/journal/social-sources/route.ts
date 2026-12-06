import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/journal/social-sources
 *
 * The owner's own social posts, so a Social Story in the Journal can start
 * from one of them. This only lists what the admin console already holds:
 * nothing is fetched from a social network and nothing is synchronized.
 * Selecting a post fills a draft; it never publishes.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "articles.view");
  if (guard.denied) return guard.response;
  try {
    const items = await db.socialContent.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        body: true,
        mediaUrls: true,
        status: true,
        createdAt: true,
      },
    });
    return ok({ items }, "Social posts loaded.");
  } catch (e) {
    return fail(
      "Failed to load social posts.",
      [serverErrorId(e, "v1/admin/journal/social-sources")],
      500,
    );
  }
}
