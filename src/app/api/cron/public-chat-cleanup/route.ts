import { NextResponse, type NextRequest } from "next/server";
import { verifyCronAuth } from "@/lib/cron-auth";
import { db } from "@/lib/db";
import { serverErrorId } from "@/lib/http/safe-error";
import { PUBLIC_CHAT_RETENTION_MS } from "@/lib/alamin-ai/public-chat";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/public-chat-cleanup
 *
 * Deletes expired anonymous public AI chat conversations (`AiChatConversation`
 * rows owned by `public:<sha256>` keys from `src/lib/alamin-ai/public-chat.ts`)
 * along with their associated `AiChatMessage` rows inside a bounded batch.
 * Authenticated user/admin conversations are never touched.
 *
 * Config:
 * - PUBLIC_CHAT_RETENTION_HOURS (default: 720h / 30d matching PUBLIC_CHAT_RETENTION_MS, min 1, max 2160)
 * - PUBLIC_CHAT_CLEANUP_BATCH_LIMIT (default: 500, min 1, max 5000)
 *
 * Auth: x-cron-secret / Authorization: Bearer CRON_SECRET.
 */
export async function GET(request: NextRequest) {
  const auth = verifyCronAuth(request);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, message: "Unauthorized", data: null, meta: {}, errors: [auth.error] },
      { status: auth.status }
    );
  }

  const now = new Date();
  try {
    const defaultHours = Math.max(1, Math.floor(PUBLIC_CHAT_RETENTION_MS / (60 * 60 * 1000)));
    const retentionHoursRaw = Number(process.env.PUBLIC_CHAT_RETENTION_HOURS ?? String(defaultHours));
    const retentionHours = Number.isFinite(retentionHoursRaw)
      ? Math.min(2160, Math.max(1, Math.floor(retentionHoursRaw)))
      : defaultHours;
    const limitRaw = Number(process.env.PUBLIC_CHAT_CLEANUP_BATCH_LIMIT ?? "500");
    const limit = Number.isFinite(limitRaw)
      ? Math.min(5000, Math.max(1, Math.floor(limitRaw)))
      : 500;

    const cutoff = new Date(now.getTime() - retentionHours * 60 * 60 * 1000);

    const expired = await db.aiChatConversation.findMany({
      where: {
        userId: { startsWith: "public:" },
        updatedAt: { lte: cutoff },
      },
      select: { id: true },
      orderBy: { updatedAt: "asc" },
      take: limit,
    });

    let messagesDeleted = 0;
    let conversationsDeleted = 0;
    if (expired.length > 0) {
      const ids = expired.map((r) => r.id);
      const [msgRes, convRes] = await db.$transaction([
        db.aiChatMessage.deleteMany({ where: { conversationId: { in: ids } } }),
        db.aiChatConversation.deleteMany({
          where: { id: { in: ids }, userId: { startsWith: "public:" } },
        }),
      ]);
      messagesDeleted = msgRes.count;
      conversationsDeleted = convRes.count;
    }

    return NextResponse.json({
      success: true,
      message: "Public chat cleanup completed.",
      data: { conversationsDeleted, messagesDeleted, retentionHours, limit },
      meta: { scannedAt: now.toISOString(), cutoff: cutoff.toISOString() },
      errors: [],
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: "Cron job failed",
        data: null,
        meta: {},
        errors: [serverErrorId(error, "cron/public-chat-cleanup")],
      },
      { status: 500 }
    );
  }
}
