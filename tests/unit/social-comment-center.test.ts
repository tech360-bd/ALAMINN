import { describe, expect, it } from "vitest";
import { parseMetaCommentEvents } from "@/lib/social/comment-webhook";
import { isProviderConfirmedSend } from "@/lib/social/adapters";

describe("Social Comment Center webhook parsing", () => {
  it("keeps Facebook top-level comments separate from replies on the same post", () => {
    const events = parseMetaCommentEvents({ entry: [{ id: "page-1", changes: [
      { field: "feed", value: { item: "comment", verb: "add", comment_id: "root-1", post_id: "post-1", parent_id: "post-1", from: { id: "person-1", name: "Reader" }, message: "Root comment" } },
      { field: "feed", value: { item: "comment", verb: "add", comment_id: "reply-1", post_id: "post-1", parent_id: "root-1", from: { id: "person-2", name: "Another reader" }, message: "A reply" } },
    ] }] }, "facebook");
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ accountExternalId: "page-1", commentId: "root-1", threadId: "root-1", contextExternalId: "post-1", authorName: "Reader", kind: "comment" });
    expect(events[1]).toMatchObject({ commentId: "reply-1", threadId: "root-1", kind: "comment" });
  });

  it("parses Instagram comments, bounds payload text, and only keeps HTTPS context URLs", () => {
    const events = parseMetaCommentEvents({ entry: [{ id: "ig-account", changes: [
      { field: "comments", value: { id: "ig-comment", media: { id: "ig-media" }, from: { id: "ig-user", username: "reader" }, text: "Useful post", permalink: "javascript:alert(1)" } },
      { field: "comments", value: { id: "large-comment", from: { id: "person" }, text: "x".repeat(9000), permalink_url: "https://instagram.com/p/abc" } },
    ] }] }, "instagram");
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ commentId: "ig-comment", threadId: "ig-comment", contextExternalId: "ig-media", authorName: "reader", contextUrl: null });
    expect(events[1].text).toHaveLength(8000);
    expect(events[1].contextUrl).toBe("https://instagram.com/p/abc");
  });

  it("ignores malformed payloads, unsupported platforms, and non-comment changes", () => {
    expect(parseMetaCommentEvents(null, "facebook")).toEqual([]);
    expect(parseMetaCommentEvents({ entry: [{ id: "1", changes: [{ field: "messages", value: { text: "private inbox text" } }] }] }, "facebook")).toEqual([]);
    expect(parseMetaCommentEvents({ entry: [{ id: "1", changes: [{ field: "comments", value: { id: "x", from: { id: "y" }, text: "comment" } }] }] }, "whatsapp")).toEqual([]);
  });
});

describe("provider send confirmation", () => {
  it("does not treat missing, failed, or dev-pending sends as delivered", () => {
    expect(isProviderConfirmedSend({ status: "dev_pending", providerId: null, error: "token missing", actuallySent: false })).toBe(false);
    expect(isProviderConfirmedSend({ status: "failed", providerId: null, error: "rejected", actuallySent: false })).toBe(false);
    expect(isProviderConfirmedSend({ status: "sent", providerId: null, error: null, actuallySent: true })).toBe(false);
    expect(isProviderConfirmedSend({ status: "sent", providerId: "provider-123", error: null, actuallySent: false })).toBe(false);
  });

  it("requires both adapter confirmation and a provider message ID", () => {
    expect(isProviderConfirmedSend({ status: "sent", providerId: "provider-123", error: null, actuallySent: true })).toBe(true);
  });
});
