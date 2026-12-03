import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import { streamCursorCsvResponse, yyyymmdd, type CsvColumn } from "@/lib/csv";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

type SubscriberRow = {
  id: string;
  email: string;
  status: string;
  source: string | null;
  subscribedAt: Date;
};

const COLUMNS: CsvColumn<SubscriberRow>[] = [
  { header: "id", key: "id" },
  { header: "email", key: "email" },
  { header: "status", key: "status" },
  { header: "source", key: "source" },
  { header: "subscribedAt", get: (r) => r.subscribedAt.toISOString() },
];

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "newsletter.export");
  if (guard.denied) return guard.response;

  const requestedLimit = Number(req.nextUrl.searchParams.get("limit") || "25000");
  const maxRows = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 50_000) : 25_000;
  const filename = `newsletter-${yyyymmdd()}.csv`;

  try {
    return await streamCursorCsvResponse({
      filename,
      columns: COLUMNS,
      maxRows,
      fetchBatch: ({ take, cursor }) =>
        db.newsletterSubscriber.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: {
            id: true,
            email: true,
            status: true,
            interest: true,
            createdAt: true,
          },
        }),
      mapRow: (r) => ({
        id: r.id,
        email: r.email,
        status: r.status,
        source: r.interest,
        subscribedAt: r.createdAt,
      }),
      onComplete: async ({ exportedRows, truncated }) => {
        await writeAudit(guard.session, "newsletter.exported", "NewsletterSubscriber", undefined, {
          count: exportedRows,
          truncated,
          filename,
        });
      },
    });
  } catch (e) {
    console.error("[newsletter/export] error", e);
    return NextResponse.json(
      { success: false, message: "Export failed.", data: null, meta: {}, errors: [serverErrorId(e, "v1/admin/newsletter/export")] },
      { status: 500 },
    );
  }
}
