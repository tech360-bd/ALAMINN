import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import { streamCursorCsvResponse, yyyymmdd, type CsvColumn } from "@/lib/csv";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

type ContactRow = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  organization: string | null;
  role: string | null;
  status: string;
  createdAt: Date;
};

const COLUMNS: CsvColumn<ContactRow>[] = [
  { header: "id", key: "id" },
  { header: "fullName", key: "fullName" },
  { header: "email", key: "email" },
  { header: "phone", key: "phone" },
  { header: "organization", key: "organization" },
  { header: "role", key: "role" },
  { header: "status", key: "status" },
  { header: "createdAt", get: (r) => r.createdAt.toISOString() },
];

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "contacts.export");
  if (guard.denied) return guard.response;

  const requestedLimit = Number(req.nextUrl.searchParams.get("limit") || "25000");
  const maxRows = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 50_000) : 25_000;
  const filename = `contacts-${yyyymmdd()}.csv`;

  try {
    return await streamCursorCsvResponse({
      filename,
      columns: COLUMNS,
      maxRows,
      fetchBatch: ({ take, cursor }) =>
        db.contact.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            organization: true,
            role: true,
            status: true,
            createdAt: true,
          },
        }),
      mapRow: (r) => r,
      onComplete: async ({ exportedRows, truncated }) => {
        await writeAudit(guard.session, "contacts.exported", "Contact", undefined, {
          count: exportedRows,
          truncated,
          filename,
        });
      },
    });
  } catch (e) {
    console.error("[contacts/export] error", e);
    return NextResponse.json(
      { success: false, message: "Export failed.", data: null, meta: {}, errors: [serverErrorId(e, "v1/admin/contacts/export")] },
      { status: 500 },
    );
  }
}
