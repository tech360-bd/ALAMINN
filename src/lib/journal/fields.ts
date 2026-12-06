/**
 * Field rules for journal content written through the admin console.
 * ------------------------------------------------------------------
 * Every writer (articles, case studies, family stories, uploads) validates
 * its input here, so a value that reaches the database has already been
 * checked for length, shape and — for pictures and embeds — for being an
 * address this site is willing to render.
 */
import {
  COVER_RATIOS,
  type CoverRatio,
  DEFAULT_COVER_RATIO,
  type GalleryItem,
  normalizeCoverRatio,
  normalizeFocus,
  serializeGallery,
} from "./visibility";

export const FIELD_LIMITS = {
  title: 300,
  slug: 200,
  summary: 2000,
  body: 200_000,
  category: 120,
  tags: 500,
  author: 200,
  url: 500,
  alt: 300,
  caption: 500,
  sourceUrl: 500,
  embedUrl: 500,
  galleryItems: 24,
  readingMinutes: 240,
} as const;

/**
 * Trimmed text of at most `max` characters, or null when the value is not
 * text or is too long.
 */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > max ? null : text;
}

/**
 * A picture address this site can render: a path on this site or an
 * `https://` address. Empty is null; anything else is undefined (invalid).
 */
export function cleanUrl(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const url = value.trim();
  if (url.length > FIELD_LIMITS.url) return undefined;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

/** An address that must be an absolute `https://` page (a source link). */
export function cleanHttpsUrl(value: unknown): string | null | undefined {
  const url = cleanUrl(value);
  if (url === null || url === undefined) return url;
  return url.startsWith("https://") ? url : undefined;
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A URL-safe slug, or null when the text cannot be one. */
export function cleanSlug(value: unknown): string | null {
  const text = cleanText(value, FIELD_LIMITS.slug);
  if (!text) return null;
  const slug = text.toLowerCase();
  return SLUG_RE.test(slug) ? slug : null;
}

/** Turn any title into a slug (used when the owner leaves the slug empty). */
export function slugFromTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, FIELD_LIMITS.slug)
    .replace(/-+$/g, "");
}

// ─── Authorized official embeds ──────────────────────────────────────────

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "www.youtube-nocookie.com"]);
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,24}$/;

/**
 * The embed address of an official player, or undefined when the address is
 * not one this site renders. Only the providers' own embed endpoints are
 * accepted; the page never renders arbitrary embed code.
 */
export function cleanEmbedUrl(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const raw = value.trim();
  if (raw.length > FIELD_LIMITS.embedUrl) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:") return undefined;
  const host = url.hostname.toLowerCase();
  const path = url.pathname;

  // A watch or share address is turned into the official embed address.
  if (YOUTUBE_HOSTS.has(host) && path === "/watch") {
    const id = url.searchParams.get("v") ?? "";
    return VIDEO_ID_RE.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : undefined;
  }
  if (host === "youtu.be") {
    const id = path.replace(/^\//, "");
    return VIDEO_ID_RE.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : undefined;
  }

  const official =
    (YOUTUBE_HOSTS.has(host) && path.startsWith("/embed/")) ||
    (host === "player.vimeo.com" && path.startsWith("/video/")) ||
    (host === "www.facebook.com" && path.startsWith("/plugins/")) ||
    (host === "www.instagram.com" && /^\/(p|reel|tv)\/[^/]+\/embed\/?$/.test(path)) ||
    (host === "www.linkedin.com" && path.startsWith("/embed/")) ||
    (host === "platform.twitter.com" && path.startsWith("/embed/"));
  return official ? url.toString() : undefined;
}

// ─── Cover ───────────────────────────────────────────────────────────────

export interface CoverFields {
  url: string | null;
  alt: string | null;
  focus: string | null;
  caption: string | null;
  ratio: CoverRatio | null;
}

export type Cleaned<T> = { ok: true; value: T } | { ok: false; field: string };

/**
 * A cover: picture address, description for screen readers, focal point,
 * optional caption and the frame it is shown in. Every part is optional —
 * a record without a cover stays valid.
 */
export function cleanCover(input: {
  url: unknown;
  alt: unknown;
  focus: unknown;
  caption: unknown;
  ratio: unknown;
}): Cleaned<CoverFields> {
  const url = cleanUrl(input.url);
  if (url === undefined) return { ok: false, field: "cover" };
  const alt = input.alt == null || input.alt === "" ? null : cleanText(input.alt, FIELD_LIMITS.alt);
  if (input.alt != null && input.alt !== "" && alt === null) return { ok: false, field: "coverAlt" };
  const caption =
    input.caption == null || input.caption === ""
      ? null
      : cleanText(input.caption, FIELD_LIMITS.caption);
  if (input.caption != null && input.caption !== "" && caption === null) {
    return { ok: false, field: "coverCaption" };
  }
  let focus: string | null = null;
  if (input.focus != null && input.focus !== "") {
    focus = normalizeFocus(input.focus);
    if (focus === null) return { ok: false, field: "coverFocus" };
  }
  let ratio: CoverRatio | null = null;
  if (input.ratio != null && input.ratio !== "") {
    if (typeof input.ratio !== "string" || !(COVER_RATIOS as readonly string[]).includes(input.ratio)) {
      return { ok: false, field: "coverRatio" };
    }
    ratio = input.ratio as CoverRatio;
  }
  return { ok: true, value: { url, alt, focus, caption, ratio } };
}

// ─── Gallery ─────────────────────────────────────────────────────────────

/**
 * A gallery: an array (or a JSON string holding one) of up to 24 pictures,
 * each with an address, a description and an optional focal point.
 */
export function cleanGallery(value: unknown): Cleaned<string> {
  if (value === undefined || value === null || value === "") return { ok: true, value: "[]" };
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return { ok: false, field: "gallery" };
    }
  }
  if (!Array.isArray(parsed)) return { ok: false, field: "gallery" };
  if (parsed.length > FIELD_LIMITS.galleryItems) return { ok: false, field: "gallery" };
  const items: GalleryItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") return { ok: false, field: "gallery" };
    const record = entry as Record<string, unknown>;
    const url = cleanUrl(record.url);
    if (url === undefined || url === null) return { ok: false, field: "gallery" };
    const alt = record.alt == null || record.alt === "" ? "" : cleanText(record.alt, FIELD_LIMITS.alt);
    if (alt === null) return { ok: false, field: "gallery" };
    let focus: string | null = null;
    if (record.focus != null && record.focus !== "") {
      focus = normalizeFocus(record.focus);
      if (focus === null) return { ok: false, field: "gallery" };
    }
    items.push({ url, alt, focus });
  }
  return { ok: true, value: serializeGallery(items) };
}

/** A whole number of minutes between 1 and the maximum, or the fallback. */
export function cleanReadingMinutes(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > FIELD_LIMITS.readingMinutes) {
    return fallback;
  }
  return minutes;
}

export { DEFAULT_COVER_RATIO, normalizeCoverRatio };
