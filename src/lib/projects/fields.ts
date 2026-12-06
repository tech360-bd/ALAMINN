/**
 * Field rules for project case studies.
 * -------------------------------------
 * A project record carries the twelve parts of a case study: overview,
 * problem and objectives, architecture, technology stack, modules, AI
 * workflows, role, pictures, challenges, outcomes and status, and roadmap.
 * This file holds the lists the admin console offers and the cleaners every
 * writer runs before a value reaches the database.
 *
 * Pictures reuse the journal rules (`cleanCover`, `cleanUrl`, focal points
 * and frames) so a project picture and a journal picture are checked the
 * same way.
 */
import {
  COVER_RATIOS,
  normalizeFocus,
  type CoverRatio,
} from "@/lib/journal/visibility";
import {
  cleanCover,
  cleanText,
  cleanUrl,
  FIELD_LIMITS,
  type Cleaned,
  type CoverFields,
} from "@/lib/journal/fields";

export const PROJECT_STATUSES = [
  "planned",
  "in-testing",
  "connected",
  "active",
  "on-hold",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_VISIBILITIES = ["public", "private"] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

export const PROJECT_CATEGORIES = [
  "education",
  "ai",
  "software",
  "crm",
  "automation",
  "marketing",
  "research",
  "professional-brand",
  "client-work",
] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];

export const PROJECT_EVIDENCE_STATUSES = [
  "unverified",
  "evidence-uploaded",
  "under-review",
  "verified",
  "expired",
  "rejected",
  "archived",
] as const;
export type ProjectEvidenceStatus = (typeof PROJECT_EVIDENCE_STATUSES)[number];

export const PROJECT_CONFIDENTIALITIES = [
  "public",
  "partially-anonymized",
  "fully-anonymized",
  "summary-only",
  "private",
] as const;
export type ProjectConfidentiality = (typeof PROJECT_CONFIDENTIALITIES)[number];

/**
 * Where a picture is shown on the project's own page: in the screenshots
 * and demos part, or inline in the overview or the architecture part.
 */
export const PROJECT_GALLERY_PLACEMENTS = [
  "demo",
  "overview",
  "architecture",
] as const;
export type ProjectGalleryPlacement = (typeof PROJECT_GALLERY_PLACEMENTS)[number];

export const PROJECT_LIMITS = {
  name: FIELD_LIMITS.title,
  slug: FIELD_LIMITS.slug,
  subtitle: 500,
  category: FIELD_LIMITS.category,
  shortDescription: FIELD_LIMITS.summary,
  /** Every long case-study text (overview, architecture, roadmap …). */
  longText: 20_000,
  technologies: 500,
  role: 500,
  credit: 200,
  galleryItems: FIELD_LIMITS.galleryItems,
} as const;

export { COVER_RATIOS, type CoverRatio, type CoverFields, type Cleaned };

/** True when `value` is one of the listed values. */
export function isOneOf<T extends readonly string[]>(
  list: T,
  value: unknown,
): value is T[number] {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

/**
 * A picture with a description, focal point, caption and frame — the same
 * rules as a journal cover. Every part is optional.
 */
export function cleanPicture(input: {
  url: unknown;
  alt: unknown;
  focus: unknown;
  caption: unknown;
  ratio: unknown;
}): Cleaned<CoverFields> {
  return cleanCover(input);
}

// ─── Gallery ─────────────────────────────────────────────────────────────

export interface ProjectPictureItem {
  url: string;
  alt: string;
  focus: string | null;
  caption: string | null;
  credit: string | null;
  /** A separate composition for phones, when the main one cannot be cropped. */
  mobileUrl: string | null;
  placement: ProjectGalleryPlacement;
}

function textOrNull(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? cleanText(value, max) : null;
}

/** Read a stored project gallery, ignoring anything malformed. */
export function parseProjectGallery(
  value: string | null | undefined,
): ProjectPictureItem[] {
  if (!value) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const items: ProjectPictureItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const url = typeof record.url === "string" ? record.url.trim() : "";
    if (!url) continue;
    const mobileUrl =
      typeof record.mobileUrl === "string" && record.mobileUrl.trim()
        ? record.mobileUrl.trim()
        : null;
    items.push({
      url,
      alt: typeof record.alt === "string" ? record.alt.trim() : "",
      focus: normalizeFocus(record.focus),
      caption: textOrNull(record.caption, FIELD_LIMITS.caption),
      credit: textOrNull(record.credit, PROJECT_LIMITS.credit),
      mobileUrl,
      placement: isOneOf(PROJECT_GALLERY_PLACEMENTS, record.placement)
        ? record.placement
        : "demo",
    });
  }
  return items;
}

export function serializeProjectGallery(
  items: readonly ProjectPictureItem[],
): string {
  return JSON.stringify(
    items.map((item) => ({
      url: item.url,
      alt: item.alt,
      focus: item.focus,
      caption: item.caption,
      credit: item.credit,
      mobileUrl: item.mobileUrl,
      placement: item.placement,
    })),
  );
}

/**
 * A gallery: an array (or a JSON string holding one) of up to 24 pictures.
 * Each picture needs an address this site can render; a description, focal
 * point, caption, credit, phone variant and placement are optional.
 */
export function cleanProjectGallery(value: unknown): Cleaned<string> {
  if (value === undefined || value === null || value === "") {
    return { ok: true, value: "[]" };
  }
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return { ok: false, field: "galleryItems" };
    }
  }
  if (!Array.isArray(parsed)) return { ok: false, field: "galleryItems" };
  if (parsed.length > PROJECT_LIMITS.galleryItems) {
    return { ok: false, field: "galleryItems" };
  }
  const items: ProjectPictureItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") {
      return { ok: false, field: "galleryItems" };
    }
    const record = entry as Record<string, unknown>;
    const url = cleanUrl(record.url);
    if (url === undefined || url === null) {
      return { ok: false, field: "galleryItems" };
    }
    let alt = "";
    if (record.alt != null && record.alt !== "") {
      const cleaned = cleanText(record.alt, FIELD_LIMITS.alt);
      if (cleaned === null) return { ok: false, field: "galleryItems" };
      alt = cleaned;
    }
    let focus: string | null = null;
    if (record.focus != null && record.focus !== "") {
      focus = normalizeFocus(record.focus);
      if (focus === null) return { ok: false, field: "galleryItems" };
    }
    let caption: string | null = null;
    if (record.caption != null && record.caption !== "") {
      caption = cleanText(record.caption, FIELD_LIMITS.caption);
      if (caption === null) return { ok: false, field: "galleryItems" };
    }
    let credit: string | null = null;
    if (record.credit != null && record.credit !== "") {
      credit = cleanText(record.credit, PROJECT_LIMITS.credit);
      if (credit === null) return { ok: false, field: "galleryItems" };
    }
    let mobileUrl: string | null = null;
    if (record.mobileUrl != null && record.mobileUrl !== "") {
      const cleaned = cleanUrl(record.mobileUrl);
      if (cleaned === undefined || cleaned === null) {
        return { ok: false, field: "galleryItems" };
      }
      mobileUrl = cleaned;
    }
    const placement: ProjectGalleryPlacement = isOneOf(
      PROJECT_GALLERY_PLACEMENTS,
      record.placement,
    )
      ? record.placement
      : "demo";
    items.push({ url, alt, focus, caption, credit, mobileUrl, placement });
  }
  return { ok: true, value: serializeProjectGallery(items) };
}

// ─── Dates ───────────────────────────────────────────────────────────────

/** A calendar date (`YYYY-MM-DD`) or an ISO timestamp, or null. */
export function cleanDate(value: unknown): Date | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(text)) return undefined;
  const date = new Date(text.length === 10 ? `${text}T00:00:00.000Z` : text);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
