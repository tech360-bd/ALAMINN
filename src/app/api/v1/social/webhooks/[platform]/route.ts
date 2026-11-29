import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { verifyMetaSignature } from "@/lib/social/classifier";
import { processSocialEvent } from "@/lib/social/pipeline";
import { ingestSocialCommentEvent } from "@/lib/social/comments";
import { parseMetaCommentEvents } from "@/lib/social/comment-webhook";
import { parseInboundWebhookEvents, parseWhatsappDeliveryUpdates } from "@/lib/whatsapp/sender";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ platform: string }> };
const PLATFORMS = new Set(["facebook", "instagram", "whatsapp"]);

/** GET: Meta challenge verification. The platform's signed POST is independent. */
export async function GET(req: NextRequest, ctx: Context) {
  const { platform } = await ctx.params;
  if (!PLATFORMS.has(platform)) return new NextResponse("Unsupported provider", { status: 404 });
  const url = new URL(req.url);
  const verifyToken = platform === "whatsapp"
    ? process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || process.env.META_WEBHOOK_VERIFY_TOKEN
    : process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (!verifyToken) return new NextResponse("verify token not configured", { status: 503 });
  if (url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === verifyToken) {
    return new NextResponse(url.searchParams.get("hub.challenge") || "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req: NextRequest, ctx: Context) {
  const { platform } = await ctx.params;
  if (!PLATFORMS.has(platform)) return NextResponse.json({ error: "unsupported_provider" }, { status: 404 });
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > 1_000_000) return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  const secret = platform === "whatsapp"
    ? (process.env.WHATSAPP_APP_SECRET || process.env.WHATSAPP_WEBHOOK_SECRET || process.env.META_APP_SECRET || "").trim() || null
    : (process.env.META_APP_SECRET || "").trim() || null;
  if (!secret) return NextResponse.json({ success: false, error: "webhook_not_configured", message: `${platform} webhook signing secret is not configured.` }, { status: 503 });
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), secret)) return NextResponse.json({ success: false, error: "invalid_signature", message: "Invalid signature" }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const results: string[] = [];

  if (platform === "whatsapp") {
    for (const inbound of parseInboundWebhookEvents(payload)) {
      if (!inbound.text.trim() || !inbound.accountExternalId) continue;
      const providerEventId = inbound.messageId || createHash("sha256").update(`${inbound.accountExternalId}:${inbound.from}:${inbound.timestamp}:${inbound.text}`).digest("hex").slice(0, 32);
      const result = await processSocialEvent({ platform, providerEventId, accountExternalId: inbound.accountExternalId, participantId: inbound.from, participantName: inbound.participantName, text: inbound.text, kind: inbound.type });
      results.push(result.outcome);
    }
    for (const update of parseWhatsappDeliveryUpdates(payload)) {
      const status = update.status.toLowerCase();
      const deliveryStatus = status === "read" ? "read" : status === "delivered" ? "delivered" : status === "failed" ? "failed" : status === "sent" ? "sent" : null;
      if (deliveryStatus) await db.socialMessage.updateMany({ where: { providerMessageId: update.messageId, direction: "outbound" }, data: { deliveryStatus } });
    }
  } else {
    for (const event of parseMetaCommentEvents(payload, platform)) {
      const result = await ingestSocialCommentEvent(event);
      results.push(result.outcome);
    }
    // Preserve the existing generic social-message pipeline for non-comment
    // changes. Public comments are handled only by the comment-specific parser.
    const meta = payload as { entry?: Array<{ id?: string; changes?: Array<{ field?: string; value?: Record<string, unknown> }> }> };
    for (const entry of meta.entry ?? []) for (const change of entry.changes ?? []) {
      const field = String(change.field || "").toLowerCase();
      if (["feed", "comments", "mentions"].includes(field)) continue;
      const value = change.value ?? {};
      const from = value.from && typeof value.from === "object" ? value.from as Record<string, unknown> : {};
      const text = String(value.message || value.text || "").trim();
      const participantId = String(from.id || "").trim();
      if (!entry.id || !text || !participantId) continue;
      const providerEventId = String(value.id || createHash("sha256").update(JSON.stringify(change)).digest("hex").slice(0, 32));
      const result = await processSocialEvent({ platform, providerEventId, accountExternalId: entry.id, participantId, participantName: typeof from.name === "string" ? from.name : undefined, text, kind: "message" });
      results.push(result.outcome);
    }
  }
  return NextResponse.json({ success: true, data: { results } });
}
