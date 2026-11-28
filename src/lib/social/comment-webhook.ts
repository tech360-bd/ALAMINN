export type SocialCommentWebhookEvent = {
  platform: "facebook" | "instagram";
  accountExternalId: string;
  commentId: string;
  threadId: string;
  contextExternalId: string | null;
  contextUrl: string | null;
  authorId: string;
  authorName: string | null;
  text: string;
  kind: "comment" | "mention";
};

function asText(value: unknown, maxLength: number) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, maxLength) : "";
}

function safeHttpsUrl(value: unknown) {
  if (typeof value !== "string") return null;
  try { const url = new URL(value); return url.protocol === "https:" ? url.toString().slice(0, 2000) : null; } catch { return null; }
}

/** Parse only first-party public comments/mentions from signed Meta webhook payloads. */
export function parseMetaCommentEvents(payload: unknown, platform: string): SocialCommentWebhookEvent[] {
  if (platform !== "facebook" && platform !== "instagram") return [];
  if (!payload || typeof payload !== "object") return [];
  const data = payload as { entry?: unknown };
  if (!Array.isArray(data.entry)) return [];
  const events: SocialCommentWebhookEvent[] = [];
  for (const rawEntry of data.entry) {
    if (!rawEntry || typeof rawEntry !== "object") continue;
    const entry = rawEntry as { id?: unknown; changes?: unknown };
    const accountExternalId = asText(entry.id, 180);
    if (!accountExternalId || !Array.isArray(entry.changes)) continue;
    for (const rawChange of entry.changes) {
      if (!rawChange || typeof rawChange !== "object") continue;
      const change = rawChange as { field?: unknown; value?: unknown };
      const value = change.value && typeof change.value === "object" ? change.value as Record<string, unknown> : {};
      const field = asText(change.field, 80).toLowerCase();
      const item = asText(value.item, 80).toLowerCase();
      const verb = asText(value.verb, 32).toLowerCase() || "add";
      const isComment = platform === "facebook" ? field === "feed" && (item === "comment" || item === "comment_reply") : field === "comments";
      const isMention = field === "mentions" || item === "mention";
      if ((!isComment && !isMention) || !["add", "edited", "edit"].includes(verb)) continue;
      const from = value.from && typeof value.from === "object" ? value.from as Record<string, unknown> : {};
      const media = value.media && typeof value.media === "object" ? value.media as Record<string, unknown> : {};
      const commentId = asText(value.comment_id || value.id || value.commentId, 180);
      const authorId = asText(from.id || from.username || value.from_id, 180);
      const text = asText(value.message || value.text || value.caption, 8000);
      if (!commentId || !authorId || !text) continue;
      const rawParentId = asText(value.parent_id || value.parentId, 180);
      const contextExternalId = asText(value.post_id || value.media_id || media.id, 180) || null;
      // Some providers send the parent post/media ID even for a top-level
      // comment. Only a distinct parent object denotes a reply thread.
      const parentId = rawParentId && rawParentId !== contextExternalId ? rawParentId : "";
      events.push({
        platform, accountExternalId, commentId, threadId: parentId || commentId,
        contextExternalId,
        contextUrl: safeHttpsUrl(value.permalink_url || value.permalink || value.link),
        authorId, authorName: asText(from.name || from.username, 200) || null,
        text, kind: isMention ? "mention" : "comment",
      });
    }
  }
  return events;
}
