import { db } from "@/lib/db";
import { PUBLIC_ARTICLE_WHERE, PUBLIC_CMS_WHERE } from "@/lib/journal/visibility";

export type CommentTarget = { contentType: "article" | "cms"; contentId: string; slug: string; title: string };

export async function findPublishedCommentTarget(contentType: unknown, slugValue: unknown): Promise<CommentTarget | null> {
  if ((contentType !== "article" && contentType !== "cms") || typeof slugValue !== "string") return null;
  const slug = slugValue.trim().toLowerCase();
  if (!slug || slug.length > 191) return null;
  if (contentType === "article") {
    const article = await db.article.findFirst({ where: { slug, ...PUBLIC_ARTICLE_WHERE }, select: { id: true, slug: true, title: true } });
    return article ? { contentType, contentId: article.id, slug: article.slug, title: article.title } : null;
  }
  const entry = await db.cmsEntry.findFirst({ where: { slug, ...PUBLIC_CMS_WHERE }, select: { id: true, slug: true, title: true } });
  return entry ? { contentType, contentId: entry.id, slug: entry.slug, title: entry.title } : null;
}

export function countLinks(text: string) {
  return (text.match(/(?:https?:\/\/|www\.)/gi) || []).length;
}

export function normalizeGuestEmail(value: string) {
  return value.trim().toLowerCase().slice(0, 254);
}

export function safeCommentStatus(status: string) {
  return status === "approved" || status === "pending" || status === "hidden" || status === "deleted" ? status : "pending";
}
