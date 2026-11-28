import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import type { SocialCommentWebhookEvent } from "./comment-webhook";

export { parseMetaCommentEvents } from "./comment-webhook";
export type { SocialCommentWebhookEvent } from "./comment-webhook";

export async function ingestSocialCommentEvent(event: SocialCommentWebhookEvent) {
  const providerKey = `${event.platform}:${event.accountExternalId}:${event.kind}:${event.commentId}`;
  const eventId = createHash("sha256").update(providerKey).digest("hex");
  const providerMessageId = `comment:${createHash("sha256").update(providerKey).digest("hex")}`;
  const payloadHash = createHash("sha256").update(JSON.stringify(event)).digest("hex").slice(0, 32);
  const account = await db.socialAccount.findUnique({ where: { platform_externalId: { platform: event.platform, externalId: event.accountExternalId } } });
  let receipt = await db.socialWebhookEvent.findUnique({ where: { provider_providerEventId: { provider: event.platform, providerEventId: eventId } } });
  if (receipt && (receipt.status === "processed" || receipt.status === "ignored" || receipt.status === "duplicate")) return { outcome: "duplicate_suppressed" as const };
  if (receipt && receipt.status === "received" && Date.now() - receipt.createdAt.getTime() < 120_000) return { outcome: "duplicate_in_progress" as const };
  if (receipt) {
    receipt = await db.socialWebhookEvent.update({ where: { id: receipt.id }, data: { status: "received", attempts: { increment: 1 }, error: null, payloadHash, accountId: account?.id ?? null } });
  } else {
    try {
      receipt = await db.socialWebhookEvent.create({ data: { provider: event.platform, providerEventId: eventId, payloadHash, accountId: account?.id ?? null, status: account ? "received" : "ignored" } });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") return { outcome: "duplicate_suppressed" as const };
      throw error;
    }
  }
  if (!account) {
    await db.socialWebhookEvent.update({ where: { id: receipt.id }, data: { status: "ignored", processedAt: new Date(), error: "account_not_connected" } });
    return { outcome: "ignored_unmatched_account" as const };
  }
  await db.socialAccount.update({ where: { id: account.id }, data: { webhookVerified: true } }).catch(() => undefined);
  const ownIds = [account.externalId, account.username].filter((value): value is string => !!value).map((value) => value.trim().replace(/^@/, "").toLowerCase());
  if (ownIds.includes(event.authorId.trim().replace(/^@/, "").toLowerCase())) {
    await db.socialWebhookEvent.update({ where: { id: receipt.id }, data: { status: "ignored", processedAt: new Date(), error: "own_comment" } });
    return { outcome: "ignored_own" as const };
  }
  try {
    const existingMessage = await db.socialMessage.findUnique({ where: { providerMessageId }, select: { id: true } });
    if (existingMessage) {
      await db.socialWebhookEvent.update({ where: { id: receipt.id }, data: { status: "duplicate", processedAt: new Date() } });
      return { outcome: "duplicate_suppressed" as const };
    }
    await db.$transaction(async (tx) => {
      const conversation = await tx.socialConversation.upsert({
        where: { accountId_externalThreadId: { accountId: account.id, externalThreadId: event.threadId } },
        create: {
          accountId: account.id, platform: event.platform, externalThreadId: event.threadId,
          participantId: event.authorId, participantName: event.authorName, kind: event.kind,
          externalContextId: event.contextExternalId, contextUrl: event.contextUrl,
          contextTitle: event.text.slice(0, 500), syncState: "webhook", lastSyncAt: new Date(),
          unreadCount: 1, status: "unread",
        },
        update: {
          participantName: event.authorName ?? undefined,
          kind: event.kind, externalContextId: event.contextExternalId ?? undefined,
          contextUrl: event.contextUrl ?? undefined, contextTitle: event.text.slice(0, 500),
          syncState: "webhook", lastSyncAt: new Date(), unreadCount: { increment: 1 },
          lastMessageAt: new Date(), status: "unread",
        },
      });
      await tx.socialMessage.create({ data: {
        conversationId: conversation.id, providerMessageId,
        direction: "inbound", kind: event.kind, senderId: event.authorId,
        senderName: event.authorName, body: event.text, deliveryStatus: "received",
      } });
      await tx.socialWebhookEvent.update({ where: { id: receipt!.id }, data: { status: "processed", processedAt: new Date(), accountId: account.id, error: null } });
    });
    return { outcome: "processed" as const };
  } catch (error) {
    await db.socialWebhookEvent.update({ where: { id: receipt.id }, data: { status: "failed", attempts: { increment: 1 }, error: String(error).slice(0, 1000) } }).catch(() => undefined);
    throw error;
  }
}
