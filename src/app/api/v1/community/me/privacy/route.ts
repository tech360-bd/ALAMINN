import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, apiOk } from "@/lib/community/server";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const setting = await db.communityUserSetting.findUnique({ where: { userId: auth.user.userId } });
  return apiOk({ profileVisibility: setting?.profileVisibility ?? "members", allowMentions: setting?.allowMentions ?? true, allowNotifications: setting?.allowNotifications ?? true });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const body = await readBoundedJsonOrThrow(req, 8 * 1024).catch(() => null) as Record<string, unknown> | null;
  if (!body) return apiError("Invalid JSON.", 400, "invalid_json");
  if (body.profileVisibility !== undefined && !["members", "private"].includes(String(body.profileVisibility))) return apiError("Profile visibility must be members or private.", 400, "invalid_visibility");
  const data = {
    ...(body.profileVisibility !== undefined ? { profileVisibility: String(body.profileVisibility) } : {}),
    ...(body.allowMentions !== undefined ? { allowMentions: body.allowMentions === true } : {}),
    ...(body.allowNotifications !== undefined ? { allowNotifications: body.allowNotifications === true } : {}),
  };
  if (!Object.keys(data).length) return apiError("No privacy setting changes supplied.", 400, "empty_update");
  const setting = await db.communityUserSetting.upsert({
    where: { userId: auth.user.userId },
    create: { userId: auth.user.userId, ...data },
    update: { ...data, updatedAt: new Date() },
  });
  return apiOk({ profileVisibility: setting.profileVisibility, allowMentions: setting.allowMentions, allowNotifications: setting.allowNotifications }, "Privacy settings updated.");
}
