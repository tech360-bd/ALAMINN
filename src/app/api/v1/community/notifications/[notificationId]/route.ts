import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk } from "@/lib/community/server";

type Context = { params: Promise<{ notificationId: string }> };
export const dynamic = "force-dynamic";
export async function PATCH(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { notificationId } = await ctx.params;
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as { read?: unknown } | null;
  const result = await db.notification.updateMany({ where: { id: notificationId, userId: auth.user.userId, type: "community" }, data: { read: body?.read === true } });
  if (!result.count) return apiError("Notification not found.", 404, "not_found");
  return apiOk({ updated: true }, "Notification updated.");
}
