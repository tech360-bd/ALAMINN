import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, pagination } from "@/lib/admin-api-server";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "website_comments.view");
  if (guard.denied) return guard.response;
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const { skip, take, page, pageSize } = pagination(req);
  const where = status && status !== "all" ? { status } : {};
  const [reports, total] = await Promise.all([
    db.websiteCommentReport.findMany({ where, orderBy: { createdAt: "desc" }, skip, take, include: { comment: true } }),
    db.websiteCommentReport.count({ where }),
  ]);
  const reporterIds = [...new Set(reports.map((r) => r.reporterId))];
  const reporters = reporterIds.length ? await db.user.findMany({ where: { id: { in: reporterIds } }, select: { id: true, name: true, email: true } }) : [];
  const byId = new Map(reporters.map((user) => [user.id, user]));
  return ok(reports.map((report) => ({ ...report, reporter: byId.get(report.reporterId) || null })), "Website comment reports loaded.", { total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
}
