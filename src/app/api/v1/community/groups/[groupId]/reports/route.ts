import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, loadGroupAccess } from "@/lib/community/server";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ groupId: string }> };
export async function GET(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group || !access.canModerate) return apiError("Group moderator permission required.", 403, "forbidden");
  const status = new URL(req.url).searchParams.get("status");
  const where = { groupId, ...(status && status !== "all" ? { status } : {}) };
  const [reports, total] = await Promise.all([
    db.communityReport.findMany({ where, orderBy: { createdAt: "desc" }, take: 100, include: { post: { select: { id: true, body: true, status: true } }, comment: { select: { id: true, body: true, status: true } } } }),
    db.communityReport.count({ where }),
  ]);
  return apiOk({ reports }, "Group reports loaded.", 200, { total });
}
