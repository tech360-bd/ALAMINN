import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import { streamCursorCsvResponse, yyyymmdd, type CsvColumn } from "@/lib/csv";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

type InquiryRow = {
  id: string;
  reference: string;
  type: string;
  status: string;
  contactName: string;
  contactEmail: string;
  createdAt: Date;
};

const COLUMNS: CsvColumn<InquiryRow>[] = [
  { header: "id", key: "id" },
  { header: "reference", key: "reference" },
  { header: "type", key: "type" },
  { header: "status", key: "status" },
  { header: "contactName", key: "contactName" },
  { header: "contactEmail", key: "contactEmail" },
  { header: "createdAt", get: (r) => r.createdAt.toISOString() },
];

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "inquiries.export");
  if (guard.denied) return guard.response;

  const requestedLimit = Number(req.nextUrl.searchParams.get("limit") || "25000");
  const maxRows = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 50_000) : 25_000;
  const filename = `inquiries-${yyyymmdd()}.csv`;

  try {
    return await streamCursorCsvResponse({
      filename,
      columns: COLUMNS,
      maxRows,
      fetchBatch: ({ take, cursor }) =>
        db.inquiry.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: {
            id: true,
            reference: true,
            type: true,
            status: true,
            createdAt: true,
            contact: { select: { fullName: true, email: true } },
          },
        }),
      mapRow: (r) => ({
        id: r.id,
        reference: r.reference,
        type: r.type,
        status: r.status,
        contactName: r.contact?.fullName ?? "",
        contactEmail: r.contact?.email ?? "",
        createdAt: r.createdAt,
      }),
      onComplete: async ({ exportedRows, truncated }) => {
        await writeAudit(guard.session, "inquiries.exported", "Inquiry", undefined, {
          count: exportedRows,
          truncated,
          filename,
        });
      },
    });
  } catch (e) {
    console.error("[inquiries/export] error", e);
    return NextResponse.json(
      { success: false, message: "Export failed.", data: null, meta: {}, errors: [serverErrorId(e, "v1/admin/inquiries/export")] },
      { status: 500 },
    );
  }
}
