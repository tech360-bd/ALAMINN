import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiOk } from "@/lib/community/server";
import { pagination } from "@/lib/admin-api-server";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { skip, take, page, pageSize } = pagination(req);
  const where = { userId: auth.user.userId, type: "community" };
  const [items, total, unread] = await Promise.all([
    db.notification.findMany({ where, orderBy: { createdAt: "desc" }, skip, take }),
    db.notification.count({ where }),
    db.notification.count({ where: { ...where, read: false } }),
  ]);
  return apiOk({ notifications: items, unread }, "Notifications loaded.", 200, { total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as { action?: unknown } | null;
  if (body?.action === "mark_all_read") {
    const result = await db.notification.updateMany({ where: { userId: auth.user.userId, type: "community", read: false }, data: { read: true } });
    return apiOk({ count: result.count }, "All community notifications marked read.");
  }
  return apiOk({ unchanged: true }, "No notification action supplied.");
}
