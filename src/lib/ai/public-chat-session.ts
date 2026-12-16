import { createHash, randomBytes } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export const PUBLIC_CHAT_COOKIE_BASE = "alamin_public_chat";
export const PUBLIC_CHAT_COOKIE_SECURE = `__Host-${PUBLIC_CHAT_COOKIE_BASE}`;
export const PUBLIC_CHAT_CONVERSATION_TTL_MS = 24 * 60 * 60 * 1000; // 24h
export const PUBLIC_CHAT_MAX_MESSAGES = 40; // total messages per conversation
export const PUBLIC_CHAT_MAX_CONTEXT_MESSAGES = 12; // last messages sent to model
export const PUBLIC_CHAT_MAX_MESSAGE_CHARS = 4000;

export type PublicChatRole = "user" | "assistant";

export type PublicChatHistoryItem = {
  role: PublicChatRole;
  content: string;
};

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashPublicChatToken(token: string): string {
  return sha256Hex(token);
}

export function createPublicChatToken(): string {
  return randomBytes(32).toString("base64url");
}

export function getPublicChatCookieName(secure: boolean): string {
  return secure ? PUBLIC_CHAT_COOKIE_SECURE : PUBLIC_CHAT_COOKIE_BASE;
}

export function readPublicChatToken(req: NextRequest): string | null {
  const secureName = getPublicChatCookieName(true);
  const plainName = getPublicChat_COOKIE_BASE_FALLBACK();
  const value =
    req.cookies.get(secureName)?.value ||
    req.cookies.get(plainName)?.value ||
    null;
  if (!value) return null;
  // Opaque token; bound length to avoid abuse.
  if (value.length < 20 || value.length > 256) return null;
  return value;
}

function getPublicChat_COOKIE_BASE_FALLBACK(): string {
  return PUBLIC_CHAT_COOKIE_BASE;
}

export function publicChatCookieOptions(expiresAt: Date) {
  const secure = process.env.NODE_ENV === "production";
  return {
    name: getPublicChatCookieName(secure),
    value: "",
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
    maxAge: Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  };
}

export function setPublicChatCookie(res: NextResponse, token: string, expiresAt: Date): void {
  const opts = publicChatCookieOptions(expiresAt);
  res.cookies.set({
    name: opts.name,
    value: token,
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
    expires: opts.expires,
    maxAge: opts.maxAge,
  });
}

export function clearPublicChatCookie(res: NextResponse): void {
  const secure = process.env.NODE_ENV === "production";
  // Clear both names to handle prefix migrations/dev-prod differences.
  for (const name of [getPublicChatCookieName(secure), PUBLIC_CHAT_COOKIE_BASE, PUBLIC_CHAT_COOKIE_SECURE]) {
    res.cookies.set({
      name,
      value: "",
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      expires: new Date(0),
      maxAge: 0,
    });
  }
}

export function isExpired(date: Date, now = new Date()): boolean {
  return date.getTime() <= now.getTime();
}

export function sanitizePublicChatMessageContent(content: string): string {
  return content.trim().slice(0, PUBLIC_CHAT_MAX_MESSAGE_CHARS);
}

export async function getOrCreatePublicConversation(params: {
  req: NextRequest;
  channel: string;
  visitorIpHash?: string | null;
}): Promise<{
  conversationId: string;
  token: string;
  created: boolean;
  expiresAt: Date;
}> {
  const now = new Date();
  const existingToken = readPublicChatToken(params.req);
  if (existingToken) {
    const tokenHash = hashPublicChatToken(existingToken);
    const existing = await db.publicAiChatConversation.findUnique({
      where: { sessionTokenHash: tokenHash },
      select: { id: true, expiresAt: true, revokedAt: true, channel: true },
    });
    if (
      existing &&
      existing.channel === params.channel &&
      !existing.revokedAt &&
      !isExpired(existing.expiresAt, now)
    ) {
      // Slide expiry on active use (bounded by TTL).
      const nextExpiry = new Date(now.getTime() + PUBLIC_CHAT_CONVERSATION_TTL_MS);
      await db.publicAiChatConversation.update({
        where: { id: existing.id },
        data: { expiresAt: nextExpiry, updatedAt: now },
      }).catch(() => null);
      return { conversationId: existing.id, token: existingToken, created: false, expiresAt: nextExpiry };
    }
  }

  const token = createPublicChatToken();
  const tokenHash = hashPublicChatToken(token);
  const expiresAt = new Date(now.getTime() + PUBLIC_CHAT_CONVERSATION_TTL_MS);
  const created = await db.publicAiChatConversation.create({
    data: {
      channel: params.channel,
      sessionTokenHash: tokenHash,
      visitorIpHash: params.visitorIpHash ?? null,
      expiresAt,
      messageCount: 0,
    },
    select: { id: true },
  });
  return { conversationId: created.id, token, created: true, expiresAt };
}

export async function countConversationMessages(conversationId: string): Promise<number> {
  return db.publicAiChatMessage.count({ where: { conversationId } });
}

export async function loadServerChatHistory(conversationId: string, limit = PUBLIC_CHAT_MAX_CONTEXT_MESSAGES): Promise<PublicChatHistoryItem[]> {
  const rows = await db.publicAiChatMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: "desc" },
    take: Math.max(0, Math.min(limit, PUBLIC_CHAT_MAX_CONTEXT_MESSAGES)),
    select: { role: true, content: true },
  });
  // Return chronological order; only server-controlled roles are trusted.
  const ordered = rows.reverse();
  const out: PublicChatHistoryItem[] = [];
  for (const row of ordered) {
    if (row.role !== "user" && row.role !== "assistant") continue;
    out.push({ role: row.role, content: sanitizePublicChatMessageContent(row.content) });
  }
  return out;
}

export async function appendPublicChatMessage(params: {
  conversationId: string;
  role: PublicChatRole;
  content: string;
  provider?: string | null;
  model?: string | null;
}): Promise<void> {
  const content = sanitizePublicChatMessageContent(params.content);
  if (!content) return;
  if (params.role !== "user" && params.role !== "assistant") {
    throw new Error("Invalid public chat role");
  }
  await db.$transaction([
    db.publicAiChatMessage.create({
      data: {
        conversationId: params.conversationId,
        role: params.role,
        content,
        provider: params.provider ?? null,
        model: params.model ?? null,
      },
      select: { id: true },
    }),
    db.publicAiChatConversation.update({
      where: { id: params.conversationId },
      data: {
        messageCount: { increment: 1 },
        lastMessageAt: new Date(),
      },
      select: { id: true },
    }),
  ]);
}

export async function revokePublicConversation(conversationId: string): Promise<void> {
  await db.publicAiChatConversation.update({
    where: { id: conversationId },
    data: { revokedAt: new Date() },
  }).catch(() => null);
}

export async function pruneExpiredPublicChatConversations(now = new Date()): Promise<number> {
  const result = await db.publicAiChatConversation.deleteMany({
    where: { expiresAt: { lte: now } },
  });
  return result.count;
}
