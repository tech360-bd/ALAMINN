import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { kitAction, kitOk, kitRead } from "@/lib/kits/api";
import { auditAltText, checkAltText } from "@/lib/seo/alt-text";

export const dynamic = "force-dynamic";

/** Media rows read by one audit run. */
const AUDIT_LIMIT = 500;
/** Rows returned to the UI after sorting (the ones needing attention come first). */
const ROWS_RETURNED = 200;

const schema = z.object({
  altText: z.string().max(600).nullable(),
  filename: z.string().max(200).optional(),
  decorative: z.boolean().optional(),
});

/**
 * GET /api/v1/admin/seo/alt-text — audit the alt text of stored media.
 * Read-only: it reports what is missing or weak; edits happen in the
 * media library.
 */
export async function GET(req: NextRequest) {
  return kitRead(req, "resources.view", async () => {
    const rows = await db.mediaAsset.findMany({
      orderBy: { createdAt: "desc" },
      take: AUDIT_LIMIT,
      select: { id: true, filename: true, url: true, altText: true },
    });
    const summary = auditAltText(rows);
    return kitOk(
      {
        total: summary.total,
        pass: summary.pass,
        warn: summary.warn,
        fail: summary.fail,
        rows: summary.rows.slice(0, ROWS_RETURNED),
        audited: rows.length,
        limit: AUDIT_LIMIT,
      },
      "Alt-text audit complete.",
    );
  });
}

/** POST /api/v1/admin/seo/alt-text — check one alt value before saving it. */
export async function POST(req: NextRequest) {
  return kitAction(req, "resources.view", schema, async (data) =>
    kitOk(
      checkAltText(data.altText, {
        filename: data.filename,
        decorative: data.decorative,
      }),
      "Alt text checked.",
    ),
  );
}
