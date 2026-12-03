import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import { streamCursorCsvResponse, yyyymmdd, type CsvColumn } from "@/lib/csv";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

type OpportunityRow = {
  id: string;
  title: string;
  stage: string;
  priority: string;
  contactName: string;
  value: number | null;
  createdAt: Date;
};

const COLUMNS: CsvColumn<OpportunityRow>[] = [
  { header: "id", key: "id" },
  { header: "title", key: "title" },
  { header: "stage", key: "stage" },
  { header: "priority", key: "priority" },
  { header: "contactName", key: "contactName" },
  { header: "value", key: "value" },
  { header: "createdAt", get: (r) => r.createdAt.toISOString() },
];

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "opportunities.export");
  if (guard.denied) return guard.response;

  const requestedLimit = Number(req.nextUrl.searchParams.get("limit") || "25000");
  const maxRows = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 50_000) : 25_000;
  const filename = `opportunities-${yyyymmdd()}.csv`;

  try {
    return await streamCursorCsvResponse({
      filename,
      columns: COLUMNS,
      maxRows,
      fetchBatch: ({ take, cursor }) =>
        db.opportunity.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: {
            id: true,
            title: true,
            stage: true,
            priority: true,
            value: true,
            createdAt: true,
            contact: { select: { fullName: true } },
          },
        }),
      mapRow: (r) => ({
        id: r.id,
        title: r.title,
        stage: r.stage,
        priority: r.priority,
        contactName: r.contact?.fullName ?? "",
        value: r.value,
        createdAt: r.createdAt,
      }),
      onComplete: async ({ exportedRows, truncated }) => {
        await writeAudit(guard.session, "opportunities.exported", "Opportunity", undefined, {
          count: exportedRows,
          truncated,
          filename,
        });
      },
    });
  } catch (e) {
    console.error("[opportunities/export] error", e);
    return NextResponse.json(
      { success: false, message: "Export failed.", data: null, meta: {}, errors: [serverErrorId(e, "v1/admin/opportunities/export")] },
      { status: 500 },
    );
  }
}
