import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { verifyMetaSignature } from "@/lib/social/classifier";
import { processSocialEvent } from "@/lib/social/pipeline";
import { ingestSocialCommentEvent } from "@/lib/social/comments";
import { parseMetaCommentEvents } from "@/lib/social/comment-webhook";
import { parseInboundWebhookEvents, parseWhatsappDeliveryUpdates } from "@/lib/whatsapp/sender";
import { db } from "@/lib/db";
import { readBoundedBytes } from "@/lib/http/bounded-body";
import { rateLimitKey } from "@/lib/auth/ratelimit";
import { createRateLimiter } from "@/lib/security/rate-limit";
import { env } from "@/lib/env";
import { getMetaWebhookSecrets, recordMetaWebhookChallenge } from "@/lib/integrations/meta-setup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ platform: string }> };
const PLATFORMS = new Set(["facebook", "instagram", "whatsapp"]);
const MAX_WEBHOOK_AGE_MS = 15 * 60 * 1000;
const socialWebhookLimiter = createRateLimiter({ limit: 300, windowMs: 60_000, maxKeys: 10_000 });

function safeVerifyTokenEqual(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** GET: Meta challenge verification. The platform's signed POST is independent. */
export async function GET(req: NextRequest, ctx: Context) {
  const { platform } = await ctx.params;
  if (!PLATFORMS.has(platform)) return new NextResponse("Unsupported provider", { status: 404 });
  const url = new URL(req.url);
  const envVerifyToken = platform === "whatsapp" ? null : env().metaWebhookVerifyToken;
  const metaSecrets = platform === "whatsapp" || envVerifyToken ? null : await getMetaWebhookSecrets();
  const verifyToken = platform === "whatsapp"
    ? env().whatsappWebhookVerifyToken || env().metaWebhookVerifyToken
    : envVerifyToken || metaSecrets?.verifyToken;
  if (!verifyToken) return new NextResponse("verify token not configured", { status: 503 });
  if (url.searchParams.get("hub.mode") === "subscribe" && safeVerifyTokenEqual(url.searchParams.get("hub.verify_token"), verifyToken)) {
    if (platform === "facebook" || platform === "instagram") await recordMetaWebhookChallenge(platform).catch(() => undefined);
    return new NextResponse(url.searchParams.get("hub.challenge") || "", {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req: NextRequest, ctx: Context) {
  const rl = socialWebhookLimiter.consume(rateLimitKey(req));
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000))) } },
    );
  }
  const { platform } = await ctx.params;
  if (!PLATFORMS.has(platform)) return NextResponse.json({ error: "unsupported_provider" }, { status: 404 });
  const raw = await readBoundedBytes(req, 1_000_000);
  if (!raw.ok) return NextResponse.json({ error: raw.code }, { status: raw.status });
  if (platform !== "whatsapp" && env().metaAppSecret && env().integrationOAuthMetaClientSecret && env().metaAppSecret !== env().integrationOAuthMetaClientSecret) {
    return NextResponse.json({ success: false, error: "webhook_not_configured", message: "Meta app credential configuration is inconsistent." }, { status: 503 });
  }
  const envMetaSecret = env().metaAppSecret || env().integrationOAuthMetaClientSecret;
  const metaSecrets = platform === "whatsapp" || envMetaSecret ? null : await getMetaWebhookSecrets();
  const secret = platform === "whatsapp"
    ? (process.env.WHATSAPP_APP_SECRET || process.env.WHATSAPP_WEBHOOK_SECRET || env().metaAppSecret || "").trim() || null
    : (envMetaSecret || metaSecrets?.appSecret || "").trim() || null;
  if (!secret) return NextResponse.json({ success: false, error: "webhook_not_configured", message: `${platform} webhook signing secret is not configured.` }, { status: 503 });
  if (!verifyMetaSignature(raw.bytes, req.headers.get("x-hub-signature-256"), secret)) return NextResponse.json({ success: false, error: "invalid_signature", message: "Invalid signature" }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw.bytes)); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const results: string[] = [];

  if (platform === "whatsapp") {
    const now = Date.now();
    for (const inbound of parseInboundWebhookEvents(payload)) {
      if (!inbound.text.trim() || !inbound.accountExternalId) continue;
      // Reject stale/future-skewed webhook timestamps (replay defense; normalize sec vs ms).
      const tsRaw = Number(inbound.timestamp);
      if (Number.isFinite(tsRaw) && tsRaw > 0) {
        const tsMs = tsRaw < 1e11 ? tsRaw * 1000 : tsRaw;
        if (Math.abs(now - tsMs) > MAX_WEBHOOK_AGE_MS) {
          results.push("stale_ignored");
          continue;
        }
      }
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
    // Canonical Messenger & Instagram `entry[].messaging[]` DM events
    const metaDm = payload as {
      entry?: Array<{
        id?: string;
        messaging?: Array<{
          sender?: { id?: string; name?: string };
          recipient?: { id?: string };
          timestamp?: number | string;
          message?: { mid?: string; text?: string; is_echo?: boolean };
        }>;
      }>;
    };
    const nowDm = Date.now();
    for (const entry of metaDm.entry ?? []) {
      for (const dm of entry.messaging ?? []) {
        if (dm.message?.is_echo) continue;
        const tsRaw = Number(dm.timestamp);
        if (Number.isFinite(tsRaw) && tsRaw > 0) {
          const tsMs = tsRaw < 1e11 ? tsRaw * 1000 : tsRaw;
          if (Math.abs(nowDm - tsMs) > MAX_WEBHOOK_AGE_MS) {
            results.push("stale_ignored");
            continue;
          }
        }
        const text = String(dm.message?.text || "").trim();
        const participantId = String(dm.sender?.id || "").trim();
        const accountExternalId = String(entry.id || dm.recipient?.id || "").trim();
        if (!accountExternalId || !text || !participantId || participantId === accountExternalId) continue;
        const providerEventId =
          dm.message?.mid ||
          createHash("sha256")
            .update(`${accountExternalId}:${participantId}:${dm.timestamp ?? ""}:${text}`)
            .digest("hex")
            .slice(0, 32);
        const result = await processSocialEvent({
          platform,
          providerEventId,
          accountExternalId,
          participantId,
          participantName: typeof dm.sender?.name === "string" ? dm.sender.name : undefined,
          text,
          kind: "message",
        });
        results.push(result.outcome);
      }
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
