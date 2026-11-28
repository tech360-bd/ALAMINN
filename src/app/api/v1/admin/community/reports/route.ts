import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, pagination } from "@/lib/admin-api-server";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "community.moderate");
  if (guard.denied) return guard.response;
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const groupId = url.searchParams.get("groupId");
  const reason = url.searchParams.get("reason");
  const { skip, take, page, pageSize } = pagination(req);
  const where = {
    ...(status && status !== "all" ? { status } : {}),
    ...(groupId ? { groupId } : {}),
    ...(reason && reason !== "all" ? { reason } : {}),
  };
  const [reports, total] = await Promise.all([
    db.communityReport.findMany({ where, orderBy: { createdAt: "desc" }, skip, take,
      include: { group: { select: { id: true, name: true } }, post: { select: { id: true, body: true, authorId: true, status: true } }, comment: { select: { id: true, body: true, authorId: true, status: true, postId: true } } },
    }),
    db.communityReport.count({ where }),
  ]);
  const ids = [...new Set(reports.map((report) => report.reporterId))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const userMap = new Map(users.map((user) => [user.id, user]));
  return ok(reports.map((report) => ({ ...report, reporter: userMap.get(report.reporterId) || null })), "Community reports loaded.", { total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
}
