/**
 * Shared ingestion path for the unified inbox.
 *
 * Used by the authenticated admin API and by signed provider webhooks so that
 * both routes apply the same validation, contact matching, idempotency and
 * audit behaviour. No provider is contacted here.
 */
import type { Session } from "@/lib/auth";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/admin-api-server";
import { findContactMatch, makeExternalRef } from "@/lib/inbox/contacts";

export interface IngestInboxInput {
  channel: "email" | "whatsapp" | "messenger" | "instagram" | "website_chat" | "social";
  accountId: string;
  externalThreadId: string;
  body: string;
  direction: "inbound" | "outbound";
  subject?: string;
  displayName?: string;
  email?: string;
  phone?: string;
  idempotencyKey?: string;
  attachments?: { name: string; url: string; mimeType?: string; size?: number }[];
}

export interface IngestResult {
  conversationId: string;
  messageId: string;
  contactId: string | null;
  duplicate: boolean;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

function duplicateResult(existing: { conversationId: string; id: string }): IngestResult {
  return {
    conversationId: existing.conversationId,
    messageId: existing.id,
    contactId: null,
    duplicate: true,
  };
}

/** Idempotent upsert of a conversation/message pair. */
export async function ingestInboxMessage(
  input: IngestInboxInput,
  session: Session
): Promise<IngestResult> {
  // Keep the common replay path cheap. The same check is repeated inside the
  // transaction below, because two deliveries can both pass this first read.
  if (input.idempotencyKey) {
    const existing = await db.inboxMessage.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) return duplicateResult(existing);
  }

  let result: IngestResult;
  try {
    result = await db.$transaction(async (tx) => {
      // Re-check after entering the transaction. If another request wins the
      // insert race, its unique constraint rolls back this transaction's
      // conversation unread-count update as well as the message write.
      if (input.idempotencyKey) {
        const existing = await tx.inboxMessage.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        });
        if (existing) return duplicateResult(existing);
      }

      const externalRef = makeExternalRef(input.channel, input.externalThreadId);
      const contacts = await tx.inboxContact.findMany({
        where: {
          OR: [
            { externalRef },
            ...(input.email ? [{ email: input.email.trim().toLowerCase() }] : []),
          ],
        },
        take: 50,
      });
      const matched = findContactMatch(contacts, { ...input, externalRef });
      let contactId = matched?.id ?? null;
      if (!contactId && (input.email || input.phone || input.displayName)) {
        const created = await tx.inboxContact.create({
          data: {
            displayName: input.displayName || input.email || input.phone || externalRef,
            email: input.email?.trim().toLowerCase() || null,
            phone: input.phone?.trim() || null,
            externalRef,
          },
        });
        contactId = created.id;
      }

      const conversation = await tx.inboxConversation.upsert({
        where: {
          channel_accountId_externalThreadId: {
            channel: input.channel,
            accountId: input.accountId,
            externalThreadId: input.externalThreadId,
          },
        },
        create: {
          channel: input.channel,
          accountId: input.accountId,
          externalThreadId: input.externalThreadId,
          contactId,
          subject: input.subject,
          status: input.direction === "inbound" ? "unread" : "open",
          unreadCount: input.direction === "inbound" ? 1 : 0,
          lastMessageAt: new Date(),
        },
        update: {
          contactId: contactId ?? undefined,
          lastMessageAt: new Date(),
          ...(input.direction === "inbound" ? { unreadCount: { increment: 1 }, status: "unread" } : {}),
        },
      });

      const message = await tx.inboxMessage.create({
        data: {
          conversationId: conversation.id,
          providerMessageId: input.idempotencyKey || null,
          idempotencyKey: input.idempotencyKey || null,
          direction: input.direction,
          body: input.body,
          attachments: JSON.stringify(input.attachments ?? []),
          senderType: input.direction === "inbound" ? "contact" : "agent",
          deliveryStatus: "received",
        },
      });
      await tx.inboxAudit.create({
        data: {
          conversationId: conversation.id,
          action: "inbox_message_ingested",
          actorId: session.userId,
          meta: JSON.stringify({ channel: input.channel, messageId: message.id }),
        },
      });
      return {
        conversationId: conversation.id,
        messageId: message.id,
        contactId,
        duplicate: false,
      };
    });
  } catch (error) {
    // A concurrent request may have inserted the same idempotency key after
    // our transaction's read. The transaction has rolled back, so returning
    // the winner's row cannot leave a second message or unread increment.
    if (!input.idempotencyKey || !isUniqueViolation(error)) throw error;
    const existing = await db.inboxMessage.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (!existing) throw error;
    return duplicateResult(existing);
  }

  if (!result.duplicate) {
    await writeAudit(session, "inbox_conversation_ingested", "InboxConversation", result.conversationId, {
      channel: input.channel,
    });
  }
  return result;
}
