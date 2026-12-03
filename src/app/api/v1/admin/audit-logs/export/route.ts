import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/admin-api-server";
import { streamCursorCsvResponse, yyyymmdd, type CsvColumn } from "@/lib/csv";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

type AuditRow = {
  id: string;
  action: string;
  resource: string | null;
  resourceId: string | null;
  actorName: string;
  createdAt: Date;
  meta: string | null;
};

const COLUMNS: CsvColumn<AuditRow>[] = [
  { header: "id", key: "id" },
  { header: "action", key: "action" },
  { header: "resource", key: "resource" },
  { header: "resourceId", key: "resourceId" },
  { header: "actorName", key: "actorName" },
  { header: "createdAt", get: (r) => r.createdAt.toISOString() },
  { header: "meta", key: "meta" },
];

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "audit_logs.export");
  if (guard.denied) return guard.response;

  const requestedLimit = Number(req.nextUrl.searchParams.get("limit") || "25000");
  const maxRows = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 50_000) : 25_000;
  const filename = `audit-logs-${yyyymmdd()}.csv`;

  try {
    return await streamCursorCsvResponse({
      filename,
      columns: COLUMNS,
      maxRows,
      fetchBatch: ({ take, cursor }) =>
        db.auditLog.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: {
            id: true,
            action: true,
            resource: true,
            resourceId: true,
            meta: true,
            createdAt: true,
            actor: { select: { name: true, email: true } },
          },
        }),
      mapRow: (r) => ({
        id: r.id,
        action: r.action,
        resource: r.resource,
        resourceId: r.resourceId,
        actorName: r.actor?.name || r.actor?.email || "—",
        createdAt: r.createdAt,
        meta: r.meta,
      }),
      onComplete: async ({ exportedRows, truncated }) => {
        await writeAudit(guard.session, "audit_logs.exported", "AuditLog", undefined, {
          count: exportedRows,
          truncated,
          filename,
        });
      },
    });
  } catch (e) {
    console.error("[audit-logs/export] error", e);
    return NextResponse.json(
      { success: false, message: "Export failed.", data: null, meta: {}, errors: [serverErrorId(e, "v1/admin/audit-logs/export")] },
      { status: 500 },
    );
  }
}
