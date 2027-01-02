/**
 * Server-side public-chat conversation ownership (P1 remediation).
 *
 * Anonymous visitors are identified only by a server-issued HttpOnly cookie
 * token. The DB stores HMAC hashes of that token (`public:<sha256>`), never
 * the raw token and never a client-supplied visitor id. Conversation access
 * always checks ownership server-side; unknown/foreign ids behave as "new
 * conversation" so ids cannot be enumerated.
 */
import { createHash } from "node:crypto";
import { redactSensitiveText } from "@/lib/security/conversation-redaction";

export const PUBLIC_CHAT_RETENTION_MS = 30 * 24 * 60 * 60_000;
export const PUBLIC_CHAT_HISTORY_LIMIT = 8;

export function visitorOwnerKey(token: string): string {
  return `public:${createHash("sha256").update(`alo-public-chat:${token}`).digest("hex")}`;
}

export function isOwnedConversation(conversationUserId: string | null | undefined, token: string): boolean {
  if (!conversationUserId || !token) return false;
  return conversationUserId === visitorOwnerKey(token);
}

export function isExpiredConversation(createdAt: Date | string, nowMs = Date.now()): boolean {
  const t = createdAt instanceof Date ? createdAt.getTime() : Date.parse(createdAt);
  return Number.isNaN(t) || nowMs - t > PUBLIC_CHAT_RETENTION_MS;
}

export interface StoredChatTurn {
  role: string;
  content: string;
}

/** Build the model history strictly from server-stored rows (roles are server-set). */
export function buildServerHistory(rows: StoredChatTurn[]): Array<{ role: "user" | "assistant"; content: string }> {
  return rows
    .filter((m) => m.role === "user" || m.role === "assistant")
    .slice(-PUBLIC_CHAT_HISTORY_LIMIT)
    .map((m) => ({ role: m.role as "user" | "assistant", content: redactSensitiveText(m.content).slice(0, 4000) }));
}
