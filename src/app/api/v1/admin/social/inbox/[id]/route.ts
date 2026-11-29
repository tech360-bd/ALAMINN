import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { db } from "@/lib/db";
export const dynamic = "force-dynamic"; export const runtime = "nodejs";
import { getAdapter, isProviderConfirmedSend } from "@/lib/social/adapters";
import {
  SEND_THROUGH_PLATFORM_KEY,
  parseSendThroughPlatform,
} from "@/lib/social/communication-controls";
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) { const g = await requirePermission(req, "social.view"); if (g.denied) return g.response; const { id } = await ctx.params;
  const conv = await db.socialConversation.findFirst({ where: { id, kind: "message" }, include: { account: true, messages: { orderBy: { createdAt: "asc" }, take: 100 } } }); if (!conv) return fail("Not found", ["not_found"], 404);
  const decisions = await db.socialReplyDecision.findMany({ where: { conversationId: id }, orderBy: { createdAt: "desc" }, take: 10 });
  return ok({ ...conv, account: { ...conv.account, tokenEncrypted: undefined }, decisions }); }
/** Manual reply — ALWAYS available, even when global automation is OFF (spec §5). Never blocked by the automation switch. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) { const g = await requirePermission(req, "social.inbox.reply"); if (g.denied) return g.response; const { id } = await ctx.params;
  const b = await readJson<{ text?: string; action?: string; assignedUserId?: string; status?: string }>(req);
  const conv = await db.socialConversation.findFirst({ where: { id, kind: "message" }, include: { account: true } }); if (!conv) return fail("Not found", ["not_found"], 404);
  if (b?.action === "assign" || b?.action === "status") { const u = await db.socialConversation.update({ where: { id }, data: { assignedUserId: b.assignedUserId ?? conv.assignedUserId, status: b.status ?? conv.status } }); return ok(u); }
  if (!b?.text?.trim()) return fail("text required", ["text_required"], 400);
  const sendSetting = await db.setting.findUnique({ where: { key: SEND_THROUGH_PLATFORM_KEY } });
  const sendThroughPlatform = parseSendThroughPlatform(sendSetting?.value);
  const out = await db.socialMessage.create({ data: { conversationId: id, direction: "outbound", body: b.text.slice(0, 8000), isOwn: true, deliveryStatus: sendThroughPlatform ? "sending" : "suppressed" } });
  await db.socialConversation.update({ where: { id }, data: { unreadCount: 0, lastMessageAt: new Date() } });

  if (!sendThroughPlatform) {
    await db.socialReplyDecision.create({ data: { conversationId: id, category: "general", confidence: 1, risk: "low", finalText: b.text, decision: "internal_note", reason: "platform_send_disabled" } });
    await writeAudit(g.session, "social_reply_saved_as_note", "SocialConversation", id, { actuallySent: false, status: "internal_note" });
    return ok({ sent: false, status: "internal_note", error: null, messageId: out.id });
  }

  if (conv.account.status !== "connected" || !conv.account.tokenEncrypted || (conv.account.tokenExpiresAt && conv.account.tokenExpiresAt <= new Date())) {
    await db.socialMessage.update({ where: { id: out.id }, data: { deliveryStatus: "failed" } });
    await db.socialReplyDecision.create({ data: { conversationId: id, category: "general", confidence: 1, risk: "low", draft: b.text, decision: "held", reason: "provider_account_not_connected" } });
    await writeAudit(g.session, "social_manual_reply_configuration_required", "SocialConversation", id, { actuallySent: false });
    return ok({ sent: false, actuallySent: false, status: "configuration_required", deliveryStatus: "failed", error: "Connect and health-check the account before sending." }, "Reply was not sent because the provider account is not connected.");
  }
  const res = await getAdapter(conv.platform).sendReply(conv.account, conv.participantId, b.text);
  const confirmed = isProviderConfirmedSend(res);
  const deliveryStatus = confirmed ? "sent" : "failed";
  await db.socialMessage.update({ where: { id: out.id }, data: { deliveryStatus, providerMessageId: confirmed ? res.providerId : null } });
  await db.socialReplyDecision.create({ data: {
    conversationId: id, category: "general", confidence: 1, risk: "low",
    finalText: confirmed ? b.text : null,
    decision: confirmed ? "manual_sent" : res.status === "dev_pending" ? "held" : "failed",
    reason: confirmed ? "provider_confirmed" : res.error || (res.status === "dev_pending" ? "provider_configuration_required" : "provider_did_not_confirm"),
  } });
  await writeAudit(g.session, "social_manual_reply", "SocialConversation", id, { actuallySent: confirmed, status: confirmed ? "sent" : res.status, deliveryStatus });
  return ok({ sent: confirmed, actuallySent: confirmed, status: confirmed ? "sent" : res.status, deliveryStatus, error: confirmed ? null : res.error }, confirmed ? "Provider confirmed the reply." : "Reply was not confirmed by the provider."); }
