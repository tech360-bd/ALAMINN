/**
 * Public reads for the Journal.
 * ---------------------------
 * The Journal is not a new publishing system. It shows records that already
 * exist, through the filters in `./visibility`:
 *
 *   Life Moments, Travel Stories, Social Stories, Research  →  Article
 *   Family Stories                                          →  FamilyPost
 *   Articles                                                →  Article
 *   Case Studies                                            →  CaseStudy
 *
 * Nothing here invents content: an empty database produces empty lists and
 * a "not found" for every address.
 */
import { db } from "@/lib/db";
import {
  type ArticleKind,
  type CoverRatio,
  type GalleryItem,
  JOURNAL_SECTIONS,
  PUBLIC_ARTICLE_WHERE,
  PUBLIC_CASE_STUDY_WHERE,
  PUBLIC_FAMILY_POST_WHERE,
  REACHABLE_ARTICLE_WHERE,
  REACHABLE_CASE_STUDY_WHERE,
  REACHABLE_FAMILY_POST_WHERE,
  articlePath,
  kindLabel,
  kindOf,
  normalizeCoverRatio,
  normalizeJournalSection,
  parseGallery,
  parseTags,
} from "./visibility";

export interface CoverView {
  url: string;
  alt: string;
  focus: string | null;
  caption: string | null;
  ratio: CoverRatio;
}

export type StoryKind = ArticleKind | "family" | "caseStudy";

export interface StoryCard {
  id: string;
  href: string;
  title: string;
  summary: string;
  kind: StoryKind;
  kindLabel: string;
  category: string;
  tags: string[];
  /** ISO date. */
  date: string;
  readingMinutes: number | null;
  featured: boolean;
  cover: CoverView | null;
  sourceUrl: string | null;
}

export interface StoryDetail extends StoryCard {
  body: string;
  gallery: GalleryItem[];
  embedUrl: string | null;
  /** True when the record is reachable but must not be listed or indexed. */
  unlisted: boolean;
}

export const FAMILY_KIND_LABEL = "Family Story";
export const CASE_STUDY_KIND_LABEL = "Case Study";

function iso(date: Date | string | null | undefined): string {
  if (!date) return new Date(0).toISOString();
  return date instanceof Date ? date.toISOString() : new Date(date).toISOString();
}

const ARTICLE_CARD_SELECT = {
  id: true,
  slug: true,
  title: true,
  summary: true,
  category: true,
  tags: true,
  journalSection: true,
  publishedAt: true,
  readingMinutes: true,
  featured: true,
  visibility: true,
  sourceUrl: true,
  coverMedia: true,
  coverAlt: true,
  coverFocus: true,
  coverCaption: true,
  coverRatio: true,
} as const;

type ArticleCardRow = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  category: string;
  tags: string | null;
  journalSection: string;
  publishedAt: Date;
  readingMinutes: number;
  featured: boolean;
  visibility: string;
  sourceUrl: string | null;
  coverMedia: string | null;
  coverAlt: string | null;
  coverFocus: string | null;
  coverCaption: string | null;
  coverRatio: string | null;
};

function articleCard(row: ArticleCardRow): StoryCard {
  const kind = kindOf(row.journalSection);
  return {
    id: row.id,
    href: articlePath(row),
    title: row.title,
    summary: row.summary,
    kind,
    kindLabel: kindLabel(row.journalSection),
    category: row.category,
    tags: parseTags(row.tags),
    date: iso(row.publishedAt),
    readingMinutes: row.readingMinutes,
    featured: row.featured,
    cover: row.coverMedia
      ? {
          url: row.coverMedia,
          alt: row.coverAlt || row.title,
          focus: row.coverFocus,
          caption: row.coverCaption,
          ratio: normalizeCoverRatio(row.coverRatio),
        }
      : null,
    sourceUrl: row.sourceUrl,
  };
}

const FAMILY_CARD_SELECT = {
  id: true,
  title: true,
  body: true,
  category: true,
  tags: true,
  createdAt: true,
  visibility: true,
  imageUrl: true,
  imageAlt: true,
  imageFocus: true,
  imageCaption: true,
} as const;

type FamilyCardRow = {
  id: string;
  title: string;
  body: string;
  category: string;
  tags: string | null;
  createdAt: Date;
  visibility: string;
  imageUrl: string | null;
  imageAlt: string | null;
  imageFocus: string | null;
  imageCaption: string | null;
};

function familyCard(row: FamilyCardRow): StoryCard {
  return {
    id: row.id,
    href: `/journal/family/${encodeURIComponent(row.id)}`,
    title: row.title,
    summary: row.body.length > 220 ? `${row.body.slice(0, 217).trimEnd()}…` : row.body,
    kind: "family",
    kindLabel: FAMILY_KIND_LABEL,
    category: row.category,
    tags: parseTags(row.tags),
    date: iso(row.createdAt),
    readingMinutes: null,
    featured: false,
    cover: row.imageUrl
      ? {
          url: row.imageUrl,
          alt: row.imageAlt || row.title,
          focus: row.imageFocus,
          caption: row.imageCaption,
          ratio: "16:10" as CoverRatio,
        }
      : null,
    sourceUrl: null,
  };
}

const CASE_STUDY_CARD_SELECT = {
  id: true,
  slug: true,
  title: true,
  category: true,
  outcome: true,
  readTime: true,
  featured: true,
  createdAt: true,
  coverImage: true,
  coverAlt: true,
  coverFocus: true,
  coverCaption: true,
  coverRatio: true,
} as const;

type CaseStudyCardRow = {
  id: string;
  slug: string;
  title: string;
  category: string;
  outcome: string;
  readTime: number;
  featured: boolean;
  createdAt: Date;
  coverImage: string | null;
  coverAlt: string | null;
  coverFocus: string | null;
  coverCaption: string | null;
  coverRatio: string | null;
};

function caseStudyCard(row: CaseStudyCardRow): StoryCard {
  return {
    id: row.id,
    href: `/case-studies/${encodeURIComponent(row.slug)}`,
    title: row.title,
    summary: row.outcome,
    kind: "caseStudy",
    kindLabel: CASE_STUDY_KIND_LABEL,
    category: row.category,
    tags: [],
    date: iso(row.createdAt),
    readingMinutes: row.readTime,
    featured: row.featured,
    cover: row.coverImage
      ? {
          url: row.coverImage,
          alt: row.coverAlt || row.title,
          focus: row.coverFocus,
          caption: row.coverCaption,
          ratio: normalizeCoverRatio(row.coverRatio),
        }
      : null,
    sourceUrl: null,
  };
}

// ─── Listings (public only) ──────────────────────────────────────────────

/** Published, public stories of one journal section, newest first. */
export async function loadSectionStories(
  section: (typeof JOURNAL_SECTIONS)[number],
  limit = 24,
): Promise<StoryCard[]> {
  const rows = await db.article
    .findMany({
      where: { ...PUBLIC_ARTICLE_WHERE, journalSection: section },
      orderBy: [{ featured: "desc" }, { publishedAt: "desc" }],
      take: limit,
      select: ARTICLE_CARD_SELECT,
    })
    .catch(() => []);
  return rows.map(articleCard);
}

/** Published, public professional articles (not journal stories). */
export async function loadPublicArticles(limit = 12): Promise<StoryCard[]> {
  const rows = await db.article
    .findMany({
      where: { ...PUBLIC_ARTICLE_WHERE, journalSection: "" },
      orderBy: [{ featured: "desc" }, { publishedAt: "desc" }],
      take: limit,
      select: ARTICLE_CARD_SELECT,
    })
    .catch(() => []);
  return rows.map(articleCard);
}

/** Published, public case studies. */
export async function loadPublicCaseStudies(limit = 12): Promise<StoryCard[]> {
  const rows = await db.caseStudy
    .findMany({
      where: PUBLIC_CASE_STUDY_WHERE,
      orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
      take: limit,
      select: CASE_STUDY_CARD_SELECT,
    })
    .catch(() => []);
  return rows.map(caseStudyCard);
}

/** Family stories the owner published, approved and made public. */
export async function loadFamilyStories(limit = 24): Promise<StoryCard[]> {
  const rows = await db.familyPost
    .findMany({
      where: PUBLIC_FAMILY_POST_WHERE,
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      take: limit,
      select: FAMILY_CARD_SELECT,
    })
    .catch(() => []);
  return rows.map(familyCard);
}

// ─── Single records (public or unlisted) ─────────────────────────────────

/** A journal story by slug. Articles (empty section) are not returned. */
export async function loadJournalStory(slug: string): Promise<StoryDetail | null> {
  const row = await db.article
    .findFirst({
      where: {
        ...REACHABLE_ARTICLE_WHERE,
        slug,
        journalSection: { in: [...JOURNAL_SECTIONS] },
      },
      select: { ...ARTICLE_CARD_SELECT, body: true, gallery: true, embedUrl: true },
    })
    .catch(() => null);
  if (!row) return null;
  return {
    ...articleCard(row),
    body: row.body,
    gallery: parseGallery(row.gallery),
    embedUrl: row.embedUrl,
    unlisted: row.visibility !== "public",
  };
}

/** Any published article by slug, including journal stories. */
export async function loadArticleBySlug(slug: string): Promise<StoryDetail | null> {
  const row = await db.article
    .findFirst({
      where: { ...REACHABLE_ARTICLE_WHERE, slug },
      select: { ...ARTICLE_CARD_SELECT, body: true, gallery: true, embedUrl: true },
    })
    .catch(() => null);
  if (!row) return null;
  return {
    ...articleCard(row),
    body: row.body,
    gallery: parseGallery(row.gallery),
    embedUrl: row.embedUrl,
    unlisted: row.visibility !== "public",
  };
}

/** A family story by id: published, approved, public or unlisted. */
export async function loadFamilyStory(id: string): Promise<StoryDetail | null> {
  const row = await db.familyPost
    .findFirst({
      where: { ...REACHABLE_FAMILY_POST_WHERE, id },
      select: { ...FAMILY_CARD_SELECT, gallery: true },
    })
    .catch(() => null);
  if (!row) return null;
  return {
    ...familyCard(row),
    body: row.body,
    gallery: parseGallery(row.gallery),
    embedUrl: null,
    unlisted: row.visibility !== "public",
  };
}

/** A case study by slug: published, public or unlisted. */
export async function loadCaseStudyBySlug(slug: string) {
  return db.caseStudy
    .findFirst({ where: { ...REACHABLE_CASE_STUDY_WHERE, slug } })
    .catch(() => null);
}

/** The section a journal path belongs to, or null when it is not one. */
export function sectionFromSlug(slug: string): (typeof JOURNAL_SECTIONS)[number] | null {
  const section = normalizeJournalSection(slug);
  return section === "" ? null : section;
}

/** Split a plain-text body into paragraphs. */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Copy for the journal section pages. */
export const SECTION_META = {
  life: {
    title: "Life Moments",
    description: "Moments from everyday life, written and published by Al Aminn.",
    empty: "No life moments have been published yet.",
  },
  travel: {
    title: "Travel Stories",
    description: "Places, journeys and what they taught me.",
    empty: "No travel stories have been published yet.",
  },
  social: {
    title: "Social Stories",
    description:
      "Posts chosen by hand from Al Aminn's social accounts, with a link back to the original.",
    empty: "No social stories have been published yet.",
  },
  research: {
    title: "Research",
    description: "Longer research notes behind the articles and case studies.",
    empty: "No research notes have been published yet.",
  },
} as const;

export const FAMILY_SECTION_META = {
  title: "Family Stories",
  description: "Family stories that the owner has approved for publication.",
  empty: "No family stories have been published yet.",
} as const;
