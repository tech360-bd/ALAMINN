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
  const contentType = url.searchParams.get("contentType");
  const q = url.searchParams.get("q")?.trim().slice(0, 80);
  const { skip, take, page, pageSize } = pagination(req);
  const where = {
    ...(status && status !== "all" ? { status } : {}),
    ...(contentType && ["article", "cms"].includes(contentType) ? { contentType } : {}),
    ...(q ? { OR: [{ targetSlug: { contains: q } }, { body: { contains: q } }, { guestName: { contains: q } }, { guestEmail: { contains: q } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    db.websiteComment.findMany({ where, orderBy: { createdAt: "desc" }, skip, take, include: { _count: { select: { replies: true, reports: true } } } }),
    db.websiteComment.count({ where }),
  ]);
  const userIds = [...new Set(rows.map((row) => row.authorId).filter((id): id is string => !!id))];
  const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }) : [];
  const byId = new Map(users.map((user) => [user.id, user]));
  return ok(rows.map((row) => ({ ...row, author: row.authorId ? byId.get(row.authorId) || null : null })), "Website comments loaded.", { total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
}
