/**
 * Signed provider webhooks for the unified inbox.
 *
 * Supported: whatsapp | messenger | instagram.
 * - GET: Meta `hub.mode=subscribe` & `hub.verify_token` challenge verification.
 * - POST: Official Meta `X-Hub-Signature-256` verification, `WHATSAPP_APP_SECRET`
 *   compatibility, standard `entry[].messaging[]` + `entry[].changes[]` parsing,
 *   echo suppression, replay-skew bounds, and idempotent ingest.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { verifyMetaSignature } from "@/lib/social/classifier";
import { parseInboundWebhookEvents } from "@/lib/whatsapp/sender";
import { ingestInboxMessage } from "@/lib/inbox/ingest";
import { readBoundedBytes } from "@/lib/http/bounded-body";
import { rateLimitKey } from "@/lib/auth/ratelimit";
import { createRateLimiter } from "@/lib/security/rate-limit";
import type { Session } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const webhookLimiter = createRateLimiter({ limit: 300, windowMs: 60_000, maxKeys: 10_000 });

type Ctx = { params: Promise<{ channel: string }> };

const WEBHOOK_SESSION: Session = {
  userId: "webhook",
  role: "VIEWER",
  email: "webhook@system.local",
  name: "Inbound Webhook",
  expiresAt: 0,
};

export type ParsedMetaMessagingEvent = {
  externalThreadId: string;
  body: string;
  displayName?: string;
  accountExternalId?: string;
  id?: string;
  timestamp?: string;
};

const MAX_FUTURE_SKEW_MS = 10 * 60_000; // 10 minutes future clock drift ceiling

function normalizeEpochMs(rawTs: unknown): number | null {
  if (rawTs === undefined || rawTs === null || rawTs === "") return null;
  const num = typeof rawTs === "number" ? rawTs : Number(rawTs);
  if (!Number.isFinite(num) || num <= 0) return null;
  // Meta WhatsApp uses seconds (~1.7e9); Messenger/Instagram messaging uses milliseconds (~1.7e12)
  return num < 1e11 ? num * 1000 : num;
}

function isTimestampAcceptable(rawTs: unknown): boolean {
  const epochMs = normalizeEpochMs(rawTs);
  if (epochMs === null) return true;
  const now = Date.now();
  if (epochMs > now + MAX_FUTURE_SKEW_MS) return false;
  const parsedMax = Number.parseInt(process.env.META_WEBHOOK_MAX_AGE_SECONDS || "900", 10);
  const maxAgeSec = Number.isFinite(parsedMax) && parsedMax > 0 ? Math.min(parsedMax, 86_400) : 900;
  if (now - epochMs > maxAgeSec * 1000) return false;
  return true;
}

/**
 * Parses both Meta's canonical Messenger/Instagram `entry[].messaging[]` format
 * AND `entry[].changes[]` message formats, ignoring outbound `is_echo` events.
 */
export function parseMetaMessagingAndChangeEvents(payload: unknown): ParsedMetaMessagingEvent[] {
  const events: ParsedMetaMessagingEvent[] = [];
  if (!payload || typeof payload !== "object") return events;

  const root = payload as {
    entry?: Array<{
      id?: string;
      time?: number;
      messaging?: Array<{
        sender?: { id?: string; name?: string };
        recipient?: { id?: string };
        timestamp?: number | string;
        message?: {
          mid?: string;
          text?: string;
          is_echo?: boolean;
          is_deleted?: boolean;
        };
      }>;
      changes?: Array<{
        field?: string;
        value?: {
          page_id?: string;
          sender?: { id?: string; name?: string };
          recipient?: { id?: string };
          timestamp?: number | string;
          message?: { mid?: string; text?: string; is_echo?: boolean };
          messages?: Array<{
            from?: { id?: string; name?: string };
            to?: { id?: string };
            id?: string;
            timestamp?: string | number;
            message?: { mid?: string; text?: string; is_echo?: boolean };
          }>;
        };
      }>;
    }>;
  };

  for (const entry of root.entry ?? []) {
    const entryAccountId = typeof entry.id === "string" ? entry.id.trim() : "";

    // 1. Canonical Messenger & Instagram `entry[].messaging[]` array
    for (const msgEvent of entry.messaging ?? []) {
      if (msgEvent.message?.is_echo || msgEvent.message?.is_deleted) continue;
      const text = msgEvent.message?.text?.trim();
      const senderId = msgEvent.sender?.id?.trim();
      if (!text || !senderId) continue;
      if (!isTimestampAcceptable(msgEvent.timestamp ?? entry.time)) continue;

      const accountExternalId =
        entryAccountId || msgEvent.recipient?.id?.trim() || undefined;
      if (accountExternalId && senderId === accountExternalId) continue;

      events.push({
        externalThreadId: senderId,
        body: text,
        displayName: msgEvent.sender?.name?.trim() || senderId,
        accountExternalId,
        id: msgEvent.message?.mid?.trim() || undefined,
        timestamp: msgEvent.timestamp !== undefined ? String(msgEvent.timestamp) : undefined,
      });
    }

    // 2. `entry[].changes[]` fallback / Business Suite format
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;
      const pageId = value.page_id?.trim() || entryAccountId;

      for (const message of value.messages ?? []) {
        if (message.message?.is_echo) continue;
        const text = message.message?.text?.trim();
        const from = message.from?.id?.trim();
        if (!text || !from) continue;
        if (!isTimestampAcceptable(message.timestamp ?? entry.time)) continue;

        events.push({
          externalThreadId: from,
          body: text,
          displayName: message.from?.name?.trim() || from,
          accountExternalId: pageId || message.to?.id?.trim() || undefined,
          id: message.id || message.message?.mid,
          timestamp: message.timestamp !== undefined ? String(message.timestamp) : undefined,
        });
      }

      if (!value.message?.is_echo) {
        const text = value.message?.text?.trim();
        const senderId = value.sender?.id?.trim();
        if (text && senderId && isTimestampAcceptable(value.timestamp ?? entry.time)) {
          events.push({
            externalThreadId: senderId,
            body: text,
            displayName: value.sender?.name?.trim() || senderId,
            accountExternalId: pageId || value.recipient?.id?.trim() || undefined,
            id: value.message?.mid?.trim() || undefined,
            timestamp: value.timestamp !== undefined ? String(value.timestamp) : undefined,
          });
        }
      }
    }
  }

  return events;
}

function signatureSecret(channel: string): string | null {
  const value =
    channel === "whatsapp"
      ? process.env.WHATSAPP_APP_SECRET ||
        process.env.WHATSAPP_WEBHOOK_SECRET ||
        process.env.META_APP_SECRET
      : process.env.META_APP_SECRET;
  return value?.trim() || null;
}

function verifyTokenForChannel(channel: string): string | null {
  const value =
    channel === "whatsapp"
      ? process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || process.env.META_WEBHOOK_VERIFY_TOKEN
      : process.env.META_WEBHOOK_VERIFY_TOKEN;
  return value?.trim() || null;
}

function channelPlatform(channel: string): string | null {
  if (channel === "whatsapp") return "whatsapp";
  if (channel === "messenger") return "facebook";
  if (channel === "instagram") return "instagram";
  return null;
}

function constantTimeTokenMatch(expected: string, provided: string | null): boolean {
  if (!provided) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * GET /api/v1/webhooks/inbox/[channel]
 * Meta webhook subscription verification (`hub.mode=subscribe`, `hub.verify_token`, `hub.challenge`).
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  const { channel } = await ctx.params;
  if (!channelPlatform(channel)) {
    return new NextResponse("Unsupported channel", { status: 404 });
  }
  const expectedToken = verifyTokenForChannel(channel);
  if (!expectedToken) {
    return new NextResponse("Webhook verify token not configured", { status: 503 });
  }

  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge") ?? "";

  if (mode === "subscribe" && constantTimeTokenMatch(expectedToken, token)) {
    return new NextResponse(challenge, {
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

export async function POST(req: NextRequest, ctx: Ctx) {
  const rl = webhookLimiter.consume(rateLimitKey(req));
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, message: "Rate limit exceeded.", data: null, meta: {}, errors: ["rate_limited"] },
      { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000))) } },
    );
  }
  const { channel } = await ctx.params;
  const platform = channelPlatform(channel);
  if (!platform) {
    return NextResponse.json(
      {
        success: false,
        message: "Unsupported inbox webhook channel.",
        data: null,
        meta: {},
        errors: ["unsupported_channel"],
      },
      { status: 404 },
    );
  }
  const secret = signatureSecret(channel);
  if (!secret) {
    return NextResponse.json(
      {
        success: false,
        message: "Webhook secret is not configured.",
        data: null,
        meta: {},
        errors: ["webhook_not_configured"],
      },
      { status: 503 },
    );
  }
  const boundedBody = await readBoundedBytes(req, 1_000_000);
  if (!boundedBody.ok) {
    return NextResponse.json(
      {
        success: false,
        message: "Invalid or oversized webhook body.",
        data: null,
        meta: {},
        errors: [boundedBody.code],
      },
      { status: boundedBody.status },
    );
  }
  if (!verifyMetaSignature(boundedBody.bytes, req.headers.get("x-hub-signature-256"), secret)) {
    return NextResponse.json(
      {
        success: false,
        message: "Invalid webhook signature.",
        data: null,
        meta: {},
        errors: ["invalid_signature"],
      },
      { status: 401 },
    );
  }
  let payload: unknown;
  try {
    const rawBody = new TextDecoder("utf-8", { fatal: true }).decode(boundedBody.bytes);
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      {
        success: false,
        message: "Invalid JSON.",
        data: null,
        meta: {},
        errors: ["invalid_json"],
      },
      { status: 400 },
    );
  }

  const events: ParsedMetaMessagingEvent[] =
    channel === "whatsapp"
      ? parseInboundWebhookEvents(payload)
          .filter((ev) => isTimestampAcceptable(ev.timestamp))
          .map((event) => ({
            externalThreadId: event.from,
            body: event.text,
            displayName: event.participantName,
            accountExternalId: event.accountExternalId,
            id: event.messageId,
            timestamp: event.timestamp,
          }))
      : parseMetaMessagingAndChangeEvents(payload);

  const results: { eventId: string | undefined; outcome: string }[] = [];
  for (const event of events) {
    const idempotencyKey = event.id
      ? `${channel}:${event.id}`
      : `${channel}:${createHash("sha256")
          .update(
            `${event.accountExternalId}:${event.externalThreadId}:${event.body}:${event.timestamp ?? ""}`,
          )
          .digest("hex")
          .slice(0, 40)}`;
    if (!event.accountExternalId) {
      results.push({ eventId: event.id, outcome: "missing_account" });
      continue;
    }
    const account = await db.socialAccount.findFirst({
      where: { platform, externalId: event.accountExternalId },
      select: { id: true },
    });
    if (!account) {
      results.push({ eventId: event.id, outcome: "unknown_account" });
      continue;
    }
    const parsed = z
      .object({
        externalThreadId: z.string().min(1).max(200),
        body: z.string().min(1).max(8000),
        displayName: z.string().max(120).optional(),
      })
      .safeParse(event);
    if (!parsed.success) {
      results.push({ eventId: event.id, outcome: "invalid_event" });
      continue;
    }
    const result = await ingestInboxMessage(
      {
        channel: channel as "whatsapp" | "messenger" | "instagram",
        accountId: account.id,
        externalThreadId: parsed.data.externalThreadId,
        body: parsed.data.body,
        displayName: parsed.data.displayName,
        direction: "inbound",
        idempotencyKey,
      },
      WEBHOOK_SESSION,
    );
    results.push({ eventId: event.id, outcome: result.duplicate ? "duplicate" : "ingested" });
  }

  return NextResponse.json({
    success: true,
    message: "Webhook processed.",
    data: { results },
    meta: {},
    errors: [],
  });
}
