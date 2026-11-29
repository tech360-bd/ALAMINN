import { NextRequest } from "next/server";
import { requirePermission, type Session } from "@/lib/auth";
import { db } from "@/lib/db";
import { checkAdminRateLimit, fail, ok, readJson, writeAudit } from "@/lib/admin-api-server";
import { getAdapter, isProviderConfirmedSend } from "@/lib/social/adapters";
import { hasPermission, normalizeRole } from "@/lib/rbac";
import { SEND_THROUGH_PLATFORM_KEY, parseSendThroughPlatform } from "@/lib/social/communication-controls";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ conversationId: string }> };

export async function GET(req: NextRequest, ctx: Context) {
  const guard = await requirePermission(req, "social.view");
  if (guard.denied) return guard.response;
  const { conversationId } = await ctx.params;
  const conversation = await db.socialConversation.findFirst({ where: { id: conversationId, kind: { in: ["comment", "mention"] } }, include: {
    account: { select: { id: true, platform: true, displayName: true, status: true, capabilities: true, tokenEncrypted: true, tokenExpiresAt: true, webhookVerified: true } },
    messages: { orderBy: { createdAt: "asc" }, take: 200 },
  } });
  if (!conversation) return fail("Social comment thread not found.", ["not_found"], 404);
  const [decisions, audit] = await Promise.all([
    db.socialReplyDecision.findMany({ where: { conversationId }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.auditLog.findMany({ where: { resource: "SocialConversation", resourceId: conversationId }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  const { tokenEncrypted, ...account } = conversation.account;
  return ok({ ...conversation, account: { ...account, hasToken: !!tokenEncrypted }, decisions, audit }, "Social comment thread loaded.");
}

export async function POST(req: NextRequest, ctx: Context) {
  const guard = await requirePermission(req, "social.inbox.reply");
  if (guard.denied) return guard.response;
  const { conversationId } = await ctx.params;
  const conversation = await db.socialConversation.findFirst({ where: { id: conversationId, kind: { in: ["comment", "mention"] } }, include: { account: true } });
  if (!conversation) return fail("Social comment thread not found.", ["not_found"], 404);
  if (!conversation.account) return fail("Connected account no longer exists.", ["account_not_found"], 404);
  const body = await readJson<{ action?: unknown; text?: unknown; messageId?: unknown; confirmPossibleDuplicate?: unknown; assignedUserId?: unknown; status?: unknown; priority?: unknown; labels?: unknown }>(req);
  if (!body) return fail("Invalid JSON.", ["invalid_json"], 400);
  const action = typeof body.action === "string" ? body.action : "send";
  if (action === "assign") {
    const assignedUserId = body.assignedUserId === null ? null : typeof body.assignedUserId === "string" ? body.assignedUserId.trim() : undefined;
    if (assignedUserId === undefined) return fail("Assignee must be a staff user ID or null.", ["invalid_assignee"], 400);
    if (assignedUserId) {
      const user = await db.user.findFirst({ where: { id: assignedUserId, status: "active" }, select: { id: true, role: true } });
      const role = user ? normalizeRole(user.role) : null;
      if (!user || !role || !hasPermission(role, "social.view")) return fail("Assignee not found or is not authorized for social moderation.", ["assignee_not_found"], 404);
    }
    const updated = await db.socialConversation.update({ where: { id: conversationId }, data: { assignedUserId } });
    await writeAudit(guard.session, "social.comment.assigned", "SocialConversation", conversationId, { assignedUserId: updated.assignedUserId });
    return ok({ id: updated.id, assignedUserId: updated.assignedUserId });
  }
  if (action === "labels") {
    if (body.labels !== undefined && !Array.isArray(body.labels)) return fail("Labels must be an array of strings.", ["invalid_labels"], 400);
    const labels = [...new Set((Array.isArray(body.labels) ? body.labels : []).filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
    const updated = await db.socialConversation.update({ where: { id: conversationId }, data: { labels: JSON.stringify(labels) } });
    await writeAudit(guard.session, "social.comment.labels_updated", "SocialConversation", conversationId, { count: labels.length });
    return ok({ id: updated.id, labels });
  }
  if (action === "priority") {
    if (typeof body.priority !== "string" || !["low", "normal", "high", "urgent"].includes(body.priority)) return fail("Invalid priority.", ["invalid_priority"], 400);
    const updated = await db.socialConversation.update({ where: { id: conversationId }, data: { priority: body.priority } });
    await writeAudit(guard.session, "social.comment.priority_updated", "SocialConversation", conversationId, { priority: updated.priority });
    return ok({ id: updated.id, priority: updated.priority });
  }
  if (action === "status") {
    if (typeof body.status !== "string" || !["unread", "pending", "resolved", "escalated"].includes(body.status)) return fail("Invalid status.", ["invalid_status"], 400);
    const updated = await db.socialConversation.update({ where: { id: conversationId }, data: { status: body.status, ...(body.status === "resolved" ? { unreadCount: 0 } : {}) } });
    await writeAudit(guard.session, "social.comment.status_updated", "SocialConversation", conversationId, { status: updated.status });
    return ok({ id: updated.id, status: updated.status });
  }
  if (action === "mark_read") {
    const updated = await db.socialConversation.update({ where: { id: conversationId }, data: { unreadCount: 0, status: "pending" } });
    return ok({ id: updated.id, status: updated.status, unreadCount: updated.unreadCount });
  }
  if (action === "retry") {
    if (typeof body.messageId !== "string" || !body.messageId) return fail("Failed message ID required.", ["message_required"], 400);
    if (body.confirmPossibleDuplicate !== true) return fail("Confirm that the provider may have accepted a timed-out send before retrying.", ["duplicate_risk_confirmation_required"], 409);
    const message = await db.socialMessage.findFirst({ where: { id: body.messageId, conversationId, direction: "outbound", deliveryStatus: "failed" } });
    if (!message) return fail("Only failed outbound replies can be retried.", ["not_retryable"], 409);
    return sendCommentReply({ guard, conversation, text: message.body, messageId: message.id, retry: true });
  }
  if (action !== "send") return fail("Unsupported comment-center action.", ["invalid_action"], 400);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 8000) return fail("Reply text must be 1–8000 characters.", ["invalid_reply"], 400);
  return sendCommentReply({ guard, conversation, text, retry: false });
}

type SocialCommentConversation = {
  id: string;
  platform: string;
  kind: string;
  externalThreadId: string;
  account: { externalId: string; tokenEncrypted: string | null; status: string; capabilities: string | null; tokenExpiresAt: Date | null };
};

async function sendCommentReply(input: {
  guard: { denied: false; session: Session };
  conversation: SocialCommentConversation;
  text: string;
  messageId?: string;
  retry: boolean;
}) {
  const { guard, conversation, text, retry } = input;
  const rate = checkAdminRateLimit(`social-comment-send:${guard.session.userId}:${conversation.id}`, 20, 60_000);
  if (!rate.allowed) return fail("Reply rate limit reached.", ["rate_limited"], 429, { retryAfterSec: rate.retryAfterSec });
  let capabilities: string[] = [];
  try { const parsed = JSON.parse(conversation.account.capabilities || "[]") as unknown; capabilities = Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []; } catch { /* fail closed */ }
  if (!["facebook", "instagram"].includes(conversation.platform) || !capabilities.includes("comments")) return fail("This account is not configured for public comment replies.", ["comment_reply_unsupported"], 409);
  const setting = await db.setting.findUnique({ where: { key: SEND_THROUGH_PLATFORM_KEY } });
  if (!parseSendThroughPlatform(setting?.value)) {
    const note = retry && input.messageId
      ? await db.socialMessage.update({ where: { id: input.messageId }, data: { deliveryStatus: "suppressed" } })
      : await db.socialMessage.create({ data: { conversationId: conversation.id, direction: "outbound", kind: conversation.kind, body: text, isOwn: true, deliveryStatus: "suppressed" } });
    await db.socialReplyDecision.create({ data: { conversationId: conversation.id, category: "general", confidence: 1, risk: "low", draft: text, decision: "internal_note", reason: "platform_send_disabled" } });
    await writeAudit(guard.session, "social.comment.reply_saved_as_note", "SocialConversation", conversation.id, { actuallySent: false, status: "internal_note" });
    return ok({ sent: false, actuallySent: false, status: "internal_note", deliveryStatus: note.deliveryStatus, messageId: note.id, error: null }, "Platform sending is disabled; saved as an internal note.");
  }
  if (conversation.account.status !== "connected" || !conversation.account.tokenEncrypted || (conversation.account.tokenExpiresAt && conversation.account.tokenExpiresAt <= new Date())) {
    const message = retry && input.messageId
      ? await db.socialMessage.update({ where: { id: input.messageId }, data: { deliveryStatus: "failed" } })
      : await db.socialMessage.create({ data: { conversationId: conversation.id, direction: "outbound", kind: conversation.kind, body: text, isOwn: true, deliveryStatus: "failed" } });
    await db.socialReplyDecision.create({ data: { conversationId: conversation.id, category: "general", confidence: 1, risk: "low", draft: text, decision: "held", reason: "provider_account_not_connected" } });
    await writeAudit(guard.session, "social.comment.reply_configuration_required", "SocialConversation", conversation.id, { actuallySent: false });
    return ok({ sent: false, actuallySent: false, status: "configuration_required", deliveryStatus: message.deliveryStatus, messageId: message.id, error: "Connect and health-check this account before sending." }, "Reply is saved but not delivered: provider account is not connected.");
  }
  let message;
  if (retry && input.messageId) {
    const claim = await db.socialMessage.updateMany({ where: { id: input.messageId, conversationId: conversation.id, direction: "outbound", deliveryStatus: "failed" }, data: { deliveryStatus: "sending" } });
    if (!claim.count) return fail("This reply is already being retried or is no longer retryable.", ["retry_claimed"], 409);
    message = await db.socialMessage.findUnique({ where: { id: input.messageId } });
    if (!message) return fail("Reply message not found.", ["not_found"], 404);
  } else {
    message = await db.socialMessage.create({ data: { conversationId: conversation.id, direction: "outbound", kind: conversation.kind, body: text, isOwn: true, deliveryStatus: "sending" } });
  }
  const commentId = conversation.externalThreadId;
  const adapter = getAdapter(conversation.platform);
  const result = await adapter.replyToComment(conversation.account, commentId, text);
  const confirmed = isProviderConfirmedSend(result);
  const deliveryStatus = confirmed ? "sent" : "failed";
  message = await db.socialMessage.update({ where: { id: message.id }, data: { deliveryStatus, providerMessageId: confirmed ? result.providerId : null } });
  await db.socialReplyDecision.create({ data: {
    conversationId: conversation.id, messageId: message.id, category: "general", confidence: 1, risk: "low",
    draft: confirmed ? undefined : text, finalText: confirmed ? text : null,
    decision: confirmed ? "manual_sent" : result.status === "unsupported" ? "unsupported" : result.status === "dev_pending" ? "held" : "failed",
    reason: confirmed ? "provider_confirmed" : result.error || result.status,
  } });
  await writeAudit(guard.session, confirmed ? "social.comment.reply_confirmed" : "social.comment.reply_not_confirmed", "SocialConversation", conversation.id, { actuallySent: confirmed, status: deliveryStatus, retry });
  const publicStatus = confirmed ? "sent" : result.status === "unsupported" ? "unsupported" : result.status === "dev_pending" ? "configuration_required" : "failed";
  return ok({ sent: confirmed, actuallySent: confirmed, status: publicStatus, deliveryStatus, messageId: message.id, providerMessageId: confirmed ? result.providerId : null, error: confirmed ? null : result.error }, confirmed ? "Provider confirmed the reply." : result.status === "unsupported" ? "This provider does not support comment replies." : result.status === "dev_pending" ? "Reply was not delivered; provider configuration is incomplete." : "Provider did not confirm the reply.");
}
