/**
 * Family page content — the one page the owner maintains himself.
 * -----------------------------------------------------------------
 * The public page at /family and the editor at /admin/family both read and
 * write through this module, so the page has exactly one shape.
 *
 * Nothing here contains a family photograph. The page ships with text and
 * the owner's own portrait; every member and every update is added by the
 * owner from the admin console.
 */
import { db } from "@/lib/db";
import { PUBLIC_FAMILY_POST_WHERE } from "@/lib/journal/visibility";

export const FAMILY_PAGE_ID = "family";

export interface FamilyMemberView {
  id: string;
  name: string;
  relation: string;
  note: string;
  photoUrl: string | null;
  photoAlt: string | null;
}

export interface FamilyPostView {
  id: string;
  title: string;
  body: string;
  imageUrl: string | null;
  imageAlt: string | null;
  /** ISO date the update was written. */
  date: string;
}

export interface FamilyContent {
  title: string;
  subtitle: string;
  intro: string;
  heroImage: string | null;
  heroAlt: string | null;
  /** `hidden` takes the page off the public site without deleting it. */
  visibility: "public" | "hidden";
  /** Keep the page out of search engines. On by default. */
  noIndex: boolean;
  members: FamilyMemberView[];
  posts: FamilyPostView[];
}

/** What the page shows until the owner saves his own text. */
export const FAMILY_DEFAULTS: FamilyContent = {
  title: "Family",
  subtitle: "The people behind the work.",
  intro:
    "A personal page for family moments, milestones and updates. Al Aminn maintains it from the admin console.",
  heroImage: "/gallery/professional-lifestyle.jpg",
  heroAlt: "Al Aminn in a blue suit beside a pool at a resort",
  visibility: "public",
  noIndex: true,
  members: [],
  posts: [],
};

export const FAMILY_LIMITS = {
  title: 120,
  subtitle: 300,
  intro: 4000,
  name: 120,
  relation: 120,
  note: 2000,
  body: 8000,
  url: 500,
  alt: 300,
} as const;

/** Trimmed text of at most `max` characters, or null when it is not text. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > max ? null : text;
}

/**
 * A picture address the site can serve: a path on this site (an upload or
 * a file in `public/`) or an `https://` address. Anything else is refused.
 */
export function cleanImageUrl(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const url = value.trim();
  if (url.length > FAMILY_LIMITS.url) return undefined;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

/** Make sure the page row exists before a member or an update is added to it. */
export async function ensureFamilyPage() {
  return db.familyPage.upsert({
    where: { id: FAMILY_PAGE_ID },
    create: { id: FAMILY_PAGE_ID },
    update: {},
  });
}

/** The saved page, or the defaults when nothing is saved or the database is unavailable. */
export async function loadFamilyContent(): Promise<FamilyContent> {
  try {
    const page = await db.familyPage.findUnique({
      where: { id: FAMILY_PAGE_ID },
      include: {
        members: {
          where: { visible: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
        // Published by the owner, approved by the owner, and public. A
        // draft, an unapproved or a private story is never loaded here.
        posts: {
          where: PUBLIC_FAMILY_POST_WHERE,
          orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
        },
      },
    });
    if (!page) return FAMILY_DEFAULTS;
    return {
      title: page.title,
      subtitle: page.subtitle,
      intro: page.intro,
      heroImage: page.heroImage,
      heroAlt: page.heroAlt,
      visibility: page.visibility === "hidden" ? "hidden" : "public",
      noIndex: page.noIndex,
      members: page.members.map((member) => ({
        id: member.id,
        name: member.name,
        relation: member.relation,
        note: member.note,
        photoUrl: member.photoUrl,
        photoAlt: member.photoAlt,
      })),
      posts: page.posts.map((post) => ({
        id: post.id,
        title: post.title,
        body: post.body,
        imageUrl: post.imageUrl,
        imageAlt: post.imageAlt,
        date: post.createdAt.toISOString(),
      })),
    };
  } catch {
    return FAMILY_DEFAULTS;
  }
}
