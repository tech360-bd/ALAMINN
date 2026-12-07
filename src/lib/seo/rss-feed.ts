/**
 * RSS 2.0 feed for the public site.
 * -------------------------------------------------------------------
 * Built from live database rows only: published, public articles, published,
 * public journal stories (Life Moments, Travel Stories, Social Stories and
 * Research) and published, public CMS entries of type "article" or "post".
 * Unlisted and private records are never included, and neither are family
 * stories. Nothing is invented here — an empty database produces a valid,
 * empty feed.
 *
 * Served at /feed.xml (application/rss+xml) and advertised from every
 * page through `<link rel="alternate" type="application/rss+xml">`.
 */

import { db } from "@/lib/db";
import { getSiteUrl } from "@/lib/aeo/llms-txt";
import {
  JOURNAL_SECTIONS,
  KIND_LABEL,
  PUBLIC_ARTICLE_WHERE,
  PUBLIC_CMS_WHERE,
} from "@/lib/journal/visibility";

/** Most recent items kept in the feed. */
export const FEED_ITEM_LIMIT = 50;

export interface FeedItem {
  title: string;
  /** Site-relative path, e.g. "/articles/example". */
  path: string;
  description: string;
  date: Date;
  categories: string[];
}

/** XML 1.0 text: escape the five predefined entities and drop control characters. */
export function escapeXml(value: string): string {
  return (
    value
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;")
  );
}

/** One site-relative path as an absolute URL; the path is escaped, never parsed. */
function absolute(siteUrl: string, path: string): string {
  return `${siteUrl.replace(/\/+$/, "")}${path}`;
}

function itemXml(siteUrl: string, item: FeedItem): string {
  const link = absolute(siteUrl, item.path);
  const categories = item.categories
    .map((category) => `      <category>${escapeXml(category)}</category>`)
    .join("\n");
  return [
    "    <item>",
    `      <title>${escapeXml(item.title)}</title>`,
    `      <link>${escapeXml(link)}</link>`,
    `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
    `      <pubDate>${item.date.toUTCString()}</pubDate>`,
    `      <description>${escapeXml(item.description)}</description>`,
    ...(categories ? [categories] : []),
    "    </item>",
  ].join("\n");
}

/** Serialise a channel. `items` must already be in the order they should appear. */
export function buildRssXml(input: {
  siteUrl: string;
  items: FeedItem[];
  /** Defaults to "/feed.xml". */
  selfPath?: string;
}): string {
  const site = input.siteUrl.replace(/\/+$/, "");
  const self = absolute(site, input.selfPath ?? "/feed.xml");
  const newest = input.items.reduce<Date | null>(
    (latest, item) => (!latest || item.date > latest ? item.date : latest),
    null,
  );
  const parts = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    "    <title>Alaminn.info — Insights</title>",
    "    <link>" + escapeXml(site + "/") + "</link>",
    "    <description>Articles and updates published on Alaminn.info: operations, sales, education-business growth and AI systems.</description>",
    "    <language>en</language>",
    `    <atom:link href="${escapeXml(self)}" rel="self" type="application/rss+xml" />`,
    ...(newest
      ? [`    <lastBuildDate>${newest.toUTCString()}</lastBuildDate>`]
      : []),
    ...input.items.map((item) => itemXml(site, item)),
    "  </channel>",
    "</rss>",
    "",
  ];
  return parts.join("\n");
}

function parseTags(value: string | null | undefined): string[] {
  if (!value) return [];
  const trimmed = value.trim();
  // CMS entries store a JSON array; articles store a comma-separated list.
  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((tag): tag is string => typeof tag === "string")
          .map((tag) => tag.trim())
          .filter(Boolean);
      }
    } catch {
      return [];
    }
    return [];
  }
  return trimmed
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function cleanText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Build the feed from live rows. Only `status: "published"` rows are read;
 * rows without a title, slug or usable date are skipped rather than guessed at.
 */
export async function generateRssFeed(): Promise<{
  body: string;
  itemCount: number;
}> {
  const [articles, journalStories, cmsEntries] = await Promise.all([
    db.article.findMany({
      where: { ...PUBLIC_ARTICLE_WHERE, journalSection: "" },
      orderBy: { publishedAt: "desc" },
      take: FEED_ITEM_LIMIT,
      select: {
        title: true,
        slug: true,
        summary: true,
        tags: true,
        publishedAt: true,
      },
    }),
    db.article.findMany({
      where: { ...PUBLIC_ARTICLE_WHERE, journalSection: { in: [...JOURNAL_SECTIONS] } },
      orderBy: { publishedAt: "desc" },
      take: FEED_ITEM_LIMIT,
      select: {
        title: true,
        slug: true,
        summary: true,
        tags: true,
        journalSection: true,
        publishedAt: true,
      },
    }),
    db.cmsEntry.findMany({
      where: { ...PUBLIC_CMS_WHERE, type: { in: ["article", "post"] } },
      orderBy: { publishedAt: "desc" },
      take: FEED_ITEM_LIMIT,
      select: {
        title: true,
        slug: true,
        summary: true,
        tags: true,
        publishedAt: true,
        updatedAt: true,
      },
    }),
  ]);

  const items: FeedItem[] = [];
  for (const article of articles) {
    const date = toDate(article.publishedAt);
    const title = cleanText(article.title);
    if (!title || !article.slug || !date) continue;
    items.push({
      title,
      path: `/articles/${encodeURIComponent(article.slug)}`,
      description: cleanText(article.summary),
      date,
      categories: parseTags(article.tags),
    });
  }
  for (const story of journalStories) {
    const date = toDate(story.publishedAt);
    const title = cleanText(story.title);
    if (!title || !story.slug || !date) continue;
    const section = (JOURNAL_SECTIONS as readonly string[]).includes(story.journalSection)
      ? KIND_LABEL[story.journalSection as (typeof JOURNAL_SECTIONS)[number]]
      : null;
    items.push({
      title,
      path: `/journal/${encodeURIComponent(story.slug)}`,
      description: cleanText(story.summary),
      date,
      categories: [...(section ? [section] : []), ...parseTags(story.tags)],
    });
  }
  for (const entry of cmsEntries) {
    const date = toDate(entry.publishedAt) ?? toDate(entry.updatedAt);
    const title = cleanText(entry.title);
    if (!title || !entry.slug || !date) continue;
    items.push({
      title,
      path: `/content/${encodeURIComponent(entry.slug)}`,
      description: cleanText(entry.summary),
      date,
      categories: parseTags(entry.tags),
    });
  }

  items.sort((a, b) => b.date.getTime() - a.date.getTime());
  const limited = items.slice(0, FEED_ITEM_LIMIT);

  return {
    body: buildRssXml({ siteUrl: getSiteUrl(), items: limited }),
    itemCount: limited.length,
  };
}
