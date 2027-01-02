import { redactSensitiveText } from "@/lib/security/conversation-redaction";

export type ConversationHistoryMessage = {
  role: "user" | "assistant";
  content: string;
};

export type ConversationContext = {
  messages: ConversationHistoryMessage[];
  /** A bounded extractive summary of older turns, or null when none were omitted. */
  summary: string | null;
};

export const DEFAULT_CONVERSATION_HISTORY_LIMIT = 12;
export const DEFAULT_CONVERSATION_MESSAGE_CHARS = 4_000;
export const DEFAULT_CONVERSATION_TOTAL_CHARS = 16_000;
export const DEFAULT_CONVERSATION_SUMMARY_CHARS = 1_200;

export interface ConversationContextOptions {
  maxMessages?: number;
  maxMessageChars?: number;
  maxTotalChars?: number;
  maxSummaryChars?: number;
}

function boundedInteger(value: number | undefined, fallback: number, minimum: number, maximum: number): number {
  return Number.isInteger(value) ? Math.max(minimum, Math.min(maximum, value!)) : fallback;
}

function cleanMessage(message: { role: unknown; content: unknown }, maxMessageChars: number): ConversationHistoryMessage | null {
  if ((message.role !== "user" && message.role !== "assistant") || typeof message.content !== "string") return null;
  const content = redactSensitiveText(message.content).trim();
  if (!content) return null;
  return { role: message.role, content: content.slice(-maxMessageChars) };
}

/**
 * Accept only server-controlled user/assistant roles, redact secrets again at
 * the model boundary, and enforce per-message/per-turn size limits.
 */
export function normalizeConversationHistory(
  history: ReadonlyArray<{ role: unknown; content: unknown }>,
  options: Pick<ConversationContextOptions, "maxMessages" | "maxMessageChars"> = {},
): ConversationHistoryMessage[] {
  const maxMessages = boundedInteger(options.maxMessages, DEFAULT_CONVERSATION_HISTORY_LIMIT, 1, 100);
  const maxMessageChars = boundedInteger(options.maxMessageChars, DEFAULT_CONVERSATION_MESSAGE_CHARS, 1, 8_000);
  const messages: ConversationHistoryMessage[] = [];
  for (const message of history.slice(-maxMessages)) {
    const cleaned = cleanMessage(message, maxMessageChars);
    if (cleaned) messages.push(cleaned);
  }
  return messages;
}

function extractiveExcerpt(content: string, maximum = 220): string {
  const flat = content.replace(/\s+/gu, " ").trim();
  if (flat.length <= maximum) return flat;
  // Keep a useful beginning and end when a long turn must be compressed. This
  // is intentionally deterministic and makes no external/provider request.
  const head = flat.slice(0, Math.max(1, Math.floor(maximum * 0.65)));
  const tail = flat.slice(-Math.max(1, Math.floor(maximum * 0.25)));
  return `${head} … ${tail}`.slice(0, maximum + 4);
}

/** Build a local, bounded extractive summary; it is not represented as an AI summary. */
export function summarizeConversationHistory(
  history: ReadonlyArray<ConversationHistoryMessage>,
  maxChars = DEFAULT_CONVERSATION_SUMMARY_CHARS,
): string {
  const limit = boundedInteger(maxChars, DEFAULT_CONVERSATION_SUMMARY_CHARS, 80, 4_000);
  const lines = history.slice(0, 20).map((message) => {
    const speaker = message.role === "user" ? "User" : "Assistant";
    return `${speaker}: ${extractiveExcerpt(message.content)}`;
  });
  const summary = lines.join(" | ");
  return summary.length > limit ? `${summary.slice(0, limit - 1)}…` : summary;
}

/**
 * Keep the newest usable turns and compress omitted older turns into a small
 * untrusted summary. The returned messages never contain system/tool roles.
 */
export function buildConversationContext(
  history: ReadonlyArray<{ role: unknown; content: unknown }>,
  options: ConversationContextOptions = {},
): ConversationContext {
  const maxMessages = boundedInteger(options.maxMessages, DEFAULT_CONVERSATION_HISTORY_LIMIT, 1, 100);
  const maxMessageChars = boundedInteger(options.maxMessageChars, DEFAULT_CONVERSATION_MESSAGE_CHARS, 1, 8_000);
  const maxTotalChars = boundedInteger(options.maxTotalChars, DEFAULT_CONVERSATION_TOTAL_CHARS, 1, 64_000);
  const maxSummaryChars = boundedInteger(options.maxSummaryChars, DEFAULT_CONVERSATION_SUMMARY_CHARS, 80, 4_000);
  const normalized = normalizeConversationHistory(history, { maxMessages: 100, maxMessageChars });

  const keptNewestFirst: ConversationHistoryMessage[] = [];
  const omitted: ConversationHistoryMessage[] = [];
  let remaining = maxTotalChars;
  for (const message of [...normalized].reverse()) {
    if (keptNewestFirst.length >= maxMessages || remaining <= 0) {
      omitted.push(message);
      continue;
    }
    const content = message.content.slice(-remaining);
    if (!content) {
      omitted.push(message);
      continue;
    }
    const kept = { role: message.role, content };
    keptNewestFirst.push(kept);
    remaining -= content.length;
  }
  // `omitted` is newest-first because it was collected in that order.
  const summary = omitted.length > 0
    ? summarizeConversationHistory([...omitted].reverse(), maxSummaryChars)
    : null;
  return { messages: keptNewestFirst.reverse(), summary };
}
