import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk, loadGroupAccess } from "@/lib/community/server";

type Context = { params: Promise<{ groupId: string }> };
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { groupId } = await ctx.params;
  const access = await loadGroupAccess(groupId, auth.user);
  if (!access.group || !access.canModerate) return apiError("Group moderator permission required.", 403, "forbidden");
  const url = new URL(req.url);
  const page = Math.max(1, Number(url.searchParams.get("page") || 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") || 25) || 25));
  const [history, total] = await Promise.all([
    db.communityModerationHistory.findMany({ where: { groupId }, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
    db.communityModerationHistory.count({ where: { groupId } }),
  ]);
  return apiOk({ history }, "Moderation history loaded.", 200, { total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
}
