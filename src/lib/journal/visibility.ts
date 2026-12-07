/**
 * Journal vocabulary: who may see what, and what kind of thing a record is.
 * -----------------------------------------------------------------------
 * Every public surface (pages, APIs, feed, sitemap, LLM files, comments,
 * search) reads its filter from this module, so a record that is not
 * `public` cannot appear in a listing by accident, and a record that is
 * `private` is never reachable at all.
 *
 *   public    listed everywhere and reachable by its address
 *   unlisted  reachable by its address, never listed (no feed, sitemap,
 *             search, hub, section page or API list)
 *   private   reachable only inside the authenticated admin console
 */

export const VISIBILITIES = ["public", "unlisted", "private"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** What a record gets when its visibility is missing or unreadable. */
export const DEFAULT_VISIBILITY: Visibility = "public";

/** Most restrictive first: the order decides which value wins a tie. */
const RESTRICTIVENESS: Record<Visibility, number> = {
  public: 0,
  unlisted: 1,
  private: 2,
};

export function isVisibility(value: unknown): value is Visibility {
  return value === "public" || value === "unlisted" || value === "private";
}

/** A known visibility, or `fallback` for anything else. */
export function normalizeVisibility(
  value: unknown,
  fallback: Visibility = DEFAULT_VISIBILITY,
): Visibility {
  return isVisibility(value) ? value : fallback;
}

/** Anyone who has the address can open it. */
export function isReachable(value: unknown): boolean {
  return value === "public" || value === "unlisted";
}

/** It may appear in a listing, a feed, the sitemap, search or an API list. */
export function isListed(value: unknown): boolean {
  return value === "public";
}

/** The stricter of two visibilities. */
export function mostRestrictive(a: Visibility, b: Visibility): Visibility {
  return RESTRICTIVENESS[a] >= RESTRICTIVENESS[b] ? a : b;
}

/** The strictest of a list; `null` for an empty list. */
export function strictest(values: readonly Visibility[]): Visibility | null {
  let result: Visibility | null = null;
  for (const value of values) {
    result = result === null ? value : mostRestrictive(result, value);
  }
  return result;
}

// ─── Statuses ───────────────────────────────────────────────────────────

export const ARTICLE_STATUSES = [
  "draft",
  "review",
  "approved",
  "scheduled",
  "published",
  "archived",
] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

/** Case studies use the same lifecycle as articles. */
export const CASE_STUDY_STATUSES = ARTICLE_STATUSES;
export type CaseStudyStatus = ArticleStatus;

/** Family stories: a draft, a published story, or an archived one. */
export const FAMILY_POST_STATUSES = ["draft", "published", "archived"] as const;
export type FamilyPostStatus = (typeof FAMILY_POST_STATUSES)[number];

export function normalizeArticleStatus(value: unknown, fallback: ArticleStatus = "draft"): ArticleStatus {
  return (ARTICLE_STATUSES as readonly string[]).includes(String(value))
    ? (value as ArticleStatus)
    : fallback;
}

export function normalizeFamilyPostStatus(value: unknown, fallback: FamilyPostStatus = "draft"): FamilyPostStatus {
  return (FAMILY_POST_STATUSES as readonly string[]).includes(String(value))
    ? (value as FamilyPostStatus)
    : fallback;
}

export function isPublishedStatus(value: unknown): boolean {
  return value === "published";
}

// ─── Content kinds ───────────────────────────────────────────────────────

/**
 * `Article.journalSection` is empty for a professional article and holds
 * the journal section for a journal story. Family stories are not stored
 * here: they are the existing `FamilyPost` records.
 */
export const JOURNAL_SECTIONS = ["life", "travel", "social", "research"] as const;
export type JournalSection = (typeof JOURNAL_SECTIONS)[number];

export const ARTICLE_KINDS = ["article", ...JOURNAL_SECTIONS] as const;
export type ArticleKind = (typeof ARTICLE_KINDS)[number];

export const KIND_LABEL: Record<ArticleKind, string> = {
  article: "Article",
  life: "Life Moment",
  travel: "Travel Story",
  social: "Social Story",
  research: "Research",
};

/** The journal section a story belongs to, or "" for a plain article. */
export function normalizeJournalSection(value: unknown): JournalSection | "" {
  return (JOURNAL_SECTIONS as readonly string[]).includes(String(value))
    ? (value as JournalSection)
    : "";
}

export function kindOf(journalSection: string | null | undefined): ArticleKind {
  const section = normalizeJournalSection(journalSection);
  return section === "" ? "article" : section;
}

export function kindLabel(journalSection: string | null | undefined): string {
  return KIND_LABEL[kindOf(journalSection)];
}

/** The public address of an article row. */
export function articlePath(row: { slug: string; journalSection?: string | null }): string {
  return kindOf(row.journalSection) === "article"
    ? `/articles/${encodeURIComponent(row.slug)}`
    : `/journal/${encodeURIComponent(row.slug)}`;
}

// ─── Prisma filters — the single source of truth ────────────────────────

/** Rows that may be listed to the public. */
export const PUBLIC_ARTICLE_WHERE = { status: "published", visibility: "public" } as const;
/** Rows that may be opened by their address (public or unlisted). */
export const REACHABLE_ARTICLE_WHERE = {
  status: "published",
  visibility: { in: ["public", "unlisted"] as string[] },
};

export const PUBLIC_CASE_STUDY_WHERE = { status: "published", visibility: "public" } as const;
export const REACHABLE_CASE_STUDY_WHERE = {
  status: "published",
  visibility: { in: ["public", "unlisted"] as string[] },
};

export const PUBLIC_CMS_WHERE = { status: "published", visibility: "public" } as const;
export const REACHABLE_CMS_WHERE = {
  status: "published",
  visibility: { in: ["public", "unlisted"] as string[] },
};

/**
 * A family story needs all three: the owner published it, the owner approved
 * it, and it is not hidden from the family page.
 */
export const PUBLIC_FAMILY_POST_WHERE = {
  status: "published",
  visibility: "public",
  ownerApproved: true,
  visible: true,
} as const;
/** Approved and published: reachable by its address even when not listed. */
export const REACHABLE_FAMILY_POST_WHERE = {
  status: "published",
  visibility: { in: ["public", "unlisted"] as string[] },
  ownerApproved: true,
};

// ─── Pictures ────────────────────────────────────────────────────────────

/** The frames a cover can be shown in. */
export const COVER_RATIOS = ["16:10", "4:3", "1:1", "3:4", "9:16", "21:9"] as const;
export type CoverRatio = (typeof COVER_RATIOS)[number];
export const DEFAULT_COVER_RATIO: CoverRatio = "16:10";

export function normalizeCoverRatio(value: unknown): CoverRatio {
  return (COVER_RATIOS as readonly string[]).includes(String(value))
    ? (value as CoverRatio)
    : DEFAULT_COVER_RATIO;
}

const FOCUS_RE = /^\d{1,3}% \d{1,3}%$/;

/** A focal point such as "50% 20%", or null when it is not one. */
export function normalizeFocus(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const focus = value.trim();
  if (!FOCUS_RE.test(focus)) return null;
  const [x, y] = focus.split(" ").map((part) => Number(part.slice(0, -1)));
  if (x > 100 || y > 100) return null;
  return focus;
}

export interface GalleryItem {
  url: string;
  alt: string;
  focus: string | null;
}

/** Read a stored gallery (JSON array), ignoring anything malformed. */
export function parseGallery(value: string | null | undefined): GalleryItem[] {
  if (!value) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const items: GalleryItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const url = typeof record.url === "string" ? record.url.trim() : "";
    if (!url) continue;
    items.push({
      url,
      alt: typeof record.alt === "string" ? record.alt.trim() : "",
      focus: normalizeFocus(record.focus),
    });
  }
  return items;
}

export function serializeGallery(items: readonly GalleryItem[]): string {
  return JSON.stringify(
    items.map((item) => ({ url: item.url, alt: item.alt, focus: item.focus })),
  );
}

/** Comma-separated tags, trimmed, without empties or duplicates. */
export function parseTags(value: string | null | undefined): string[] {
  if (!value) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of value.split(",")) {
    const tag = raw.trim();
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  return tags;
}
