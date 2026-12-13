import { NextResponse, type NextRequest } from "next/server";
import { verifyCronAuth } from "@/lib/cron-auth";
import { serverErrorId } from "@/lib/http/safe-error";
import { pruneExpiredPublicChatConversations } from "@/lib/ai/public-chat-session";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/public-chat-cleanup
 *
 * Deletes expired public AI chat conversations/messages (retention enforcement).
 * Messages are removed by DB cascade. Active (non-expired) conversations are untouched.
 *
 * Config:
 * - PUBLIC_CHAT_RETENTION_HOURS (default 24, min 1, max 168) — used as a safety cap
 *   only; primary expiry is the per-conversation expiresAt set at creation/use.
 * - PUBLIC_CHAT_CLEANUP_BATCH_LIMIT (default 500, min 1, max 5000) — max rows per run.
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
    const retentionHoursRaw = Number(process.env.PUBLIC_CHAT_RETENTION_HOURS ?? "24");
    const retentionHours = Number.isFinite(retentionHoursRaw)
      ? Math.min(168, Math.max(1, Math.floor(retentionHoursRaw)))
      : 24;
    const limitRaw = Number(process.env.PUBLIC_CHAT_CLEANUP_BATCH_LIMIT ?? "500");
    const limit = Number.isFinite(limitRaw) ? Math.min(5000, Math.max(1, Math.floor(limitRaw))) : 500;

    // Primary cleanup: expired conversations (expiresAt <= now).
    const expiredDeleted = await pruneExpiredPublicChatConversations(now);

    // Safety cap: also prune rows far beyond configured retention in case expiresAt was malformed.
    // This is bounded and only affects old rows.
    const hardCutoff = new Date(now.getTime() - retentionHours * 60 * 60 * 1000);
    const { db } = await import("@/lib/db");
    const stale = await db.publicAiChatConversation.findMany({
      where: { updatedAt: { lte: hardCutoff } },
      select: { id: true },
      take: limit,
    });
    let staleDeleted = 0;
    if (stale.length > 0) {
      const res = await db.publicAiChatConversation.deleteMany({
        where: { id: { in: stale.map((r) => r.id) }, updatedAt: { lte: hardCutoff } },
      });
      staleDeleted = res.count;
    }

    return NextResponse.json({
      success: true,
      message: "Public chat cleanup completed.",
      data: { expiredDeleted, staleDeleted, retentionHours, limit },
      meta: { scannedAt: now.toISOString() },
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
