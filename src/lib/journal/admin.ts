/**
 * Parsing of journal content written through the admin console.
 * ----------------------------------------------------------------
 * The admin API routes turn a request body into the exact columns to write,
 * or into a clear "which field is wrong" answer. Nothing here publishes:
 * `status` and `visibility` are only what the request explicitly says.
 */
import {
  ARTICLE_STATUSES,
  type ArticleStatus,
  CASE_STUDY_STATUSES,
  type CoverRatio,
  FAMILY_POST_STATUSES,
  type FamilyPostStatus,
  JOURNAL_SECTIONS,
  type Visibility,
  VISIBILITIES,
  normalizeFocus,
} from "./visibility";
import {
  type CoverFields,
  FIELD_LIMITS,
  cleanCover,
  cleanEmbedUrl,
  cleanGallery,
  cleanHttpsUrl,
  cleanSlug,
  cleanText,
  cleanUrl,
  slugFromTitle,
} from "./fields";

export type Parsed<T> = { ok: true; value: T } | { ok: false; field: string; message: string };

const FAIL = (field: string, message: string) => ({ ok: false as const, field, message });

function has(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

/** A field that must be present and non-empty. */
function requiredText(
  body: Record<string, unknown>,
  key: string,
  max: number,
): Parsed<string> {
  if (!has(body, key)) return FAIL(key, `${key} is required.`);
  const cleaned = cleanText(body[key], max);
  if (cleaned === null || cleaned === "") {
    return FAIL(key, `${key} is required and must be at most ${max} characters.`);
  }
  return { ok: true, value: cleaned };
}

/**
 * For updates: nothing when the request omits the key, but the value must
 * not be blank when it is sent.
 */
function nonEmptyText(
  body: Record<string, unknown>,
  key: string,
  max: number,
): Parsed<string | undefined> {
  if (!has(body, key)) return { ok: true, value: undefined };
  const cleaned = cleanText(body[key], max);
  if (cleaned === null || cleaned === "") {
    return FAIL(key, `${key} must be text of at most ${max} characters and must not be empty.`);
  }
  return { ok: true, value: cleaned };
}

/** An optional field: undefined when the request omits it, "" for null. */
function text(
  body: Record<string, unknown>,
  key: string,
  max: number,
): Parsed<string | undefined> {
  if (!has(body, key)) return { ok: true, value: undefined };
  const value = body[key];
  if (value === null || value === undefined) return { ok: true, value: "" };
  const cleaned = cleanText(value, max);
  if (cleaned === null) return FAIL(key, `${key} must be text of at most ${max} characters.`);
  return { ok: true, value: cleaned };
}

function optionalText(
  body: Record<string, unknown>,
  key: string,
  max: number,
): Parsed<string | null | undefined> {
  if (!has(body, key)) return { ok: true, value: undefined };
  const value = body[key];
  if (value === null || value === undefined || value === "") return { ok: true, value: null };
  const cleaned = cleanText(value, max);
  if (cleaned === null) return FAIL(key, `${key} must be text of at most ${max} characters.`);
  return { ok: true, value: cleaned };
}

function wholeNumber(
  body: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): Parsed<number | undefined> {
  if (!has(body, key)) return { ok: true, value: undefined };
  const value = Number(body[key]);
  if (!Number.isInteger(value) || value < min || value > max) {
    return FAIL(key, `${key} must be a whole number between ${min} and ${max}.`);
  }
  return { ok: true, value };
}

function oneOf<T extends string>(
  body: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): Parsed<T | undefined> {
  if (!has(body, key)) return { ok: true, value: undefined };
  const value = body[key];
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    return FAIL(key, `${key} must be one of: ${allowed.join(", ")}.`);
  }
  return { ok: true, value: value as T };
}

function flag(body: Record<string, unknown>, key: string): Parsed<boolean | undefined> {
  if (!has(body, key)) return { ok: true, value: undefined };
  const value = body[key];
  if (typeof value !== "boolean") return FAIL(key, `${key} must be true or false.`);
  return { ok: true, value };
}

function date(body: Record<string, unknown>, key: string): Parsed<Date | undefined> {
  if (!has(body, key)) return { ok: true, value: undefined };
  const value = body[key];
  if (value === null || value === "") return { ok: true, value: undefined };
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) return FAIL(key, `${key} must be a date.`);
  return { ok: true, value: parsed };
}

/** The cover columns of a record, or undefined when the body has none of them. */
function cover(
  body: Record<string, unknown>,
  urlKey: string,
): Parsed<CoverFields | undefined> {
  const keys = [urlKey, "coverAlt", "coverFocus", "coverCaption", "coverRatio"];
  if (!keys.some((key) => has(body, key))) return { ok: true, value: undefined };
  const cleaned = cleanCover({
    url: body[urlKey],
    alt: body.coverAlt,
    focus: body.coverFocus,
    caption: body.coverCaption,
    ratio: body.coverRatio,
  });
  if (!cleaned.ok) {
    const labels: Record<string, string> = {
      cover: `${urlKey} must be a path on this site or an https:// address.`,
      coverAlt: `coverAlt must be at most ${FIELD_LIMITS.alt} characters.`,
      coverCaption: `coverCaption must be at most ${FIELD_LIMITS.caption} characters.`,
      coverFocus: 'coverFocus must look like "50% 20%".',
      coverRatio: "coverRatio must be one of: 16:10, 4:3, 1:1, 3:4, 9:16, 21:9.",
    };
    return FAIL(cleaned.field, labels[cleaned.field] ?? "The cover is not valid.");
  }
  return { ok: true, value: cleaned.value };
}

function gallery(body: Record<string, unknown>): Parsed<string | undefined> {
  if (!has(body, "gallery")) return { ok: true, value: undefined };
  const cleaned = cleanGallery(body.gallery);
  if (!cleaned.ok) {
    return FAIL(
      "gallery",
      `gallery must be a list of at most ${FIELD_LIMITS.galleryItems} pictures, each with an address.`,
    );
  }
  return { ok: true, value: cleaned.value };
}

function sourceUrl(body: Record<string, unknown>): Parsed<string | null | undefined> {
  if (!has(body, "sourceUrl")) return { ok: true, value: undefined };
  const cleaned = cleanHttpsUrl(body.sourceUrl);
  if (cleaned === undefined) return FAIL("sourceUrl", "sourceUrl must be an https:// address.");
  return { ok: true, value: cleaned };
}

function embedUrl(body: Record<string, unknown>): Parsed<string | null | undefined> {
  if (!has(body, "embedUrl")) return { ok: true, value: undefined };
  const cleaned = cleanEmbedUrl(body.embedUrl);
  if (cleaned === undefined) {
    return FAIL(
      "embedUrl",
      "embedUrl must be an official embed address (YouTube, Vimeo, Facebook, Instagram, LinkedIn or X).",
    );
  }
  return { ok: true, value: cleaned };
}

function coverColumns(urlKey: string, value: CoverFields): Record<string, unknown> {
  return {
    [urlKey]: value.url,
    coverAlt: value.alt,
    coverFocus: value.focus,
    coverCaption: value.caption,
    coverRatio: value.ratio,
  };
}

/** Drop undefined so an update only writes what the request sent. */
function defined<T extends Record<string, unknown>>(data: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
}

// ─── Articles and journal stories ────────────────────────────────────────

export const ARTICLE_KIND_VALUES = ["", ...JOURNAL_SECTIONS] as const;

export interface ArticleCreate {
  slug: string;
  title: string;
  summary: string;
  body: string;
  category: string;
  tags: string | null;
  author: string;
  readingMinutes: number;
  status: ArticleStatus;
  visibility: Visibility;
  journalSection: string;
  featured: boolean;
  cover: CoverFields;
  gallery: string;
  sourceUrl: string | null;
  embedUrl: string | null;
  publishedAt: Date;
}

/**
 * A new article or journal story. A professional article still needs a
 * category, a summary and a body; a journal story only needs a title.
 * A new record starts as a draft that only the admin console can see.
 */
export function articleCreateData(body: Record<string, unknown>): Parsed<ArticleCreate> {
  const title = requiredText(body, "title", FIELD_LIMITS.title);
  if (!title.ok) return title;
  const summary = text(body, "summary", FIELD_LIMITS.summary);
  if (!summary.ok) return summary;
  const articleBody = text(body, "body", FIELD_LIMITS.body);
  if (!articleBody.ok) return articleBody;
  const category = text(body, "category", FIELD_LIMITS.category);
  if (!category.ok) return category;
  const tags = optionalText(body, "tags", FIELD_LIMITS.tags);
  if (!tags.ok) return tags;
  const author = text(body, "author", FIELD_LIMITS.author);
  if (!author.ok) return author;
  const minutes = wholeNumber(body, "readingMinutes", 1, FIELD_LIMITS.readingMinutes);
  if (!minutes.ok) return minutes;
  const status = oneOf(body, "status", ARTICLE_STATUSES);
  if (!status.ok) return status;
  const visibility = oneOf(body, "visibility", VISIBILITIES);
  if (!visibility.ok) return visibility;
  const section = oneOf(body, "journalSection", ARTICLE_KIND_VALUES);
  if (!section.ok) return section;
  const featured = flag(body, "featured");
  if (!featured.ok) return featured;
  const coverValue = cover(body, "coverMedia");
  if (!coverValue.ok) return coverValue;
  const galleryValue = gallery(body);
  if (!galleryValue.ok) return galleryValue;
  const source = sourceUrl(body);
  if (!source.ok) return source;
  const embed = embedUrl(body);
  if (!embed.ok) return embed;
  const publishedAt = date(body, "publishedAt");
  if (!publishedAt.ok) return publishedAt;

  let slug: string | null = null;
  if (has(body, "slug") && body.slug !== "" && body.slug !== null && body.slug !== undefined) {
    slug = cleanSlug(body.slug);
    if (slug === null) return FAIL("slug", "slug may only contain lowercase letters, numbers and dashes.");
  } else {
    slug = slugFromTitle(title.value);
    if (slug === "") return FAIL("slug", "A slug is required.");
  }

  const journalSection = section.value ?? "";
  const isArticle = journalSection === "";
  if (isArticle && (!summary.value || !articleBody.value || !category.value)) {
    return FAIL("summary", "An article needs a category, a summary and a body.");
  }

  return {
    ok: true,
    value: {
      slug,
      title: title.value,
      summary: summary.value ?? "",
      body: articleBody.value ?? "",
      category: category.value ?? "",
      tags: tags.value ?? null,
      author: author.value || "Al Aminn",
      readingMinutes: minutes.value ?? 5,
      status: status.value ?? "draft",
      visibility: visibility.value ?? "private",
      journalSection,
      featured: featured.value ?? false,
      cover: coverValue.value ?? { url: null, alt: null, focus: null, caption: null, ratio: null },
      gallery: galleryValue.value ?? "[]",
      sourceUrl: source.value ?? null,
      embedUrl: embed.value ?? null,
      publishedAt: publishedAt.value ?? new Date(),
    },
  };
}

/** The columns an update writes: only the keys the request sent. */
export function articleUpdateData(body: Record<string, unknown>): Parsed<Record<string, unknown>> {
  const title = nonEmptyText(body, "title", FIELD_LIMITS.title);
  if (!title.ok) return title;
  const summary = text(body, "summary", FIELD_LIMITS.summary);
  if (!summary.ok) return summary;
  const articleBody = text(body, "body", FIELD_LIMITS.body);
  if (!articleBody.ok) return articleBody;
  const category = text(body, "category", FIELD_LIMITS.category);
  if (!category.ok) return category;
  const tags = optionalText(body, "tags", FIELD_LIMITS.tags);
  if (!tags.ok) return tags;
  const author = nonEmptyText(body, "author", FIELD_LIMITS.author);
  if (!author.ok) return author;
  const minutes = wholeNumber(body, "readingMinutes", 1, FIELD_LIMITS.readingMinutes);
  if (!minutes.ok) return minutes;
  const status = oneOf(body, "status", ARTICLE_STATUSES);
  if (!status.ok) return status;
  const visibility = oneOf(body, "visibility", VISIBILITIES);
  if (!visibility.ok) return visibility;
  const section = oneOf(body, "journalSection", ARTICLE_KIND_VALUES);
  if (!section.ok) return section;
  const featured = flag(body, "featured");
  if (!featured.ok) return featured;
  const coverValue = cover(body, "coverMedia");
  if (!coverValue.ok) return coverValue;
  const galleryValue = gallery(body);
  if (!galleryValue.ok) return galleryValue;
  const source = sourceUrl(body);
  if (!source.ok) return source;
  const embed = embedUrl(body);
  if (!embed.ok) return embed;
  const publishedAt = date(body, "publishedAt");
  if (!publishedAt.ok) return publishedAt;

  return {
    ok: true,
    value: defined({
      title: title.value,
      summary: summary.value,
      body: articleBody.value,
      category: category.value,
      tags: tags.value,
      author: author.value,
      readingMinutes: minutes.value,
      status: status.value,
      visibility: visibility.value,
      journalSection: section.value,
      featured: featured.value,
      ...(coverValue.value ? coverColumns("coverMedia", coverValue.value) : {}),
      gallery: galleryValue.value,
      sourceUrl: source.value,
      embedUrl: embed.value,
      publishedAt: publishedAt.value,
    }),
  };
}

// ─── Case studies ────────────────────────────────────────────────────────

export const EVIDENCE_STATUSES = [
  "unverified",
  "evidence-uploaded",
  "under-review",
  "verified",
  "expired",
  "rejected",
  "archived",
] as const;

export const CONFIDENTIALITIES = [
  "public",
  "partially-anonymized",
  "fully-anonymized",
  "summary-only",
  "private",
] as const;

const CASE_STUDY_TEXT: [string, number][] = [
  ["context", FIELD_LIMITS.body],
  ["challenge", FIELD_LIMITS.body],
  ["role", 191],
  ["intervention", FIELD_LIMITS.body],
  ["systemBuilt", FIELD_LIMITS.body],
  ["outcome", FIELD_LIMITS.body],
];

export interface CaseStudyCreate {
  slug: string;
  title: string;
  category: string;
  context: string;
  challenge: string;
  role: string;
  intervention: string;
  systemBuilt: string;
  outcome: string;
  evidenceStatus: string;
  confidentiality: string;
  readTime: number;
  featured: boolean;
  status: ArticleStatus;
  visibility: Visibility;
  cover: CoverFields;
}

/** A new case study: a title, a slug and a category, as before. */
export function caseStudyCreateData(body: Record<string, unknown>): Parsed<CaseStudyCreate> {
  const title = requiredText(body, "title", FIELD_LIMITS.title);
  if (!title.ok) return title;
  const category = requiredText(body, "category", FIELD_LIMITS.category);
  if (!category.ok) return category;
  const fields: Record<string, string> = {};
  for (const [key, max] of CASE_STUDY_TEXT) {
    const parsed = text(body, key, max);
    if (!parsed.ok) return parsed;
    fields[key] = parsed.value ?? "";
  }
  const evidence = oneOf(body, "evidenceStatus", EVIDENCE_STATUSES);
  if (!evidence.ok) return evidence;
  const confidentiality = oneOf(body, "confidentiality", CONFIDENTIALITIES);
  if (!confidentiality.ok) return confidentiality;
  const readTime = wholeNumber(body, "readTime", 1, FIELD_LIMITS.readingMinutes);
  if (!readTime.ok) return readTime;
  const featured = flag(body, "featured");
  if (!featured.ok) return featured;
  const status = oneOf(body, "status", CASE_STUDY_STATUSES);
  if (!status.ok) return status;
  const visibility = oneOf(body, "visibility", VISIBILITIES);
  if (!visibility.ok) return visibility;
  const coverValue = cover(body, "coverImage");
  if (!coverValue.ok) return coverValue;

  let slug: string | null = null;
  if (has(body, "slug") && body.slug !== "" && body.slug !== null && body.slug !== undefined) {
    slug = cleanSlug(body.slug);
    if (slug === null) return FAIL("slug", "slug may only contain lowercase letters, numbers and dashes.");
  } else {
    slug = slugFromTitle(title.value);
    if (slug === "") return FAIL("slug", "A slug is required.");
  }

  return {
    ok: true,
    value: {
      slug,
      title: title.value,
      category: category.value,
      context: fields.context,
      challenge: fields.challenge,
      role: fields.role,
      intervention: fields.intervention,
      systemBuilt: fields.systemBuilt,
      outcome: fields.outcome,
      evidenceStatus: evidence.value ?? "unverified",
      confidentiality: confidentiality.value ?? "summary-only",
      readTime: readTime.value ?? 8,
      featured: featured.value ?? false,
      status: status.value ?? "draft",
      visibility: visibility.value ?? "private",
      cover: coverValue.value ?? { url: null, alt: null, focus: null, caption: null, ratio: null },
    },
  };
}

export function caseStudyUpdateData(body: Record<string, unknown>): Parsed<Record<string, unknown>> {
  const title = nonEmptyText(body, "title", FIELD_LIMITS.title);
  if (!title.ok) return title;
  const category = nonEmptyText(body, "category", FIELD_LIMITS.category);
  if (!category.ok) return category;
  const fields: Record<string, string | undefined> = {};
  for (const [key, max] of CASE_STUDY_TEXT) {
    const parsed = text(body, key, max);
    if (!parsed.ok) return parsed;
    fields[key] = parsed.value;
  }
  const evidence = oneOf(body, "evidenceStatus", EVIDENCE_STATUSES);
  if (!evidence.ok) return evidence;
  const confidentiality = oneOf(body, "confidentiality", CONFIDENTIALITIES);
  if (!confidentiality.ok) return confidentiality;
  const readTime = wholeNumber(body, "readTime", 1, FIELD_LIMITS.readingMinutes);
  if (!readTime.ok) return readTime;
  const featured = flag(body, "featured");
  if (!featured.ok) return featured;
  const status = oneOf(body, "status", CASE_STUDY_STATUSES);
  if (!status.ok) return status;
  const visibility = oneOf(body, "visibility", VISIBILITIES);
  if (!visibility.ok) return visibility;
  const coverValue = cover(body, "coverImage");
  if (!coverValue.ok) return coverValue;

  return {
    ok: true,
    value: defined({
      title: title.value,
      category: category.value,
      ...fields,
      evidenceStatus: evidence.value,
      confidentiality: confidentiality.value,
      readTime: readTime.value,
      featured: featured.value,
      status: status.value,
      visibility: visibility.value,
      ...(coverValue.value ? coverColumns("coverImage", coverValue.value) : {}),
    }),
  };
}

// ─── Family stories ──────────────────────────────────────────────────────

export interface FamilyPostCreate {
  title: string;
  body: string;
  imageUrl: string | null;
  imageAlt: string | null;
  imageFocus: string | null;
  imageCaption: string | null;
  category: string;
  tags: string | null;
  gallery: string;
  status: FamilyPostStatus;
  visibility: Visibility;
  visible: boolean;
}

/**
 * A new family story. Without an explicit choice it starts as a draft that
 * is private; `ownerApproved` is never read here, so a new story can never
 * be public on creation. Approval is a separate, explicit act by the owner
 * (see the approve route).
 */
export function familyPostCreateData(body: Record<string, unknown>): Parsed<FamilyPostCreate> {
  const title = requiredText(body, "title", 120);
  if (!title.ok) return title;
  const postBody = text(body, "body", 8000);
  if (!postBody.ok) return postBody;
  const imageUrl = has(body, "imageUrl") ? cleanUrl(body.imageUrl) : null;
  if (imageUrl === undefined) return FAIL("imageUrl", "imageUrl must be a path on this site or an https:// address.");
  const imageAlt = optionalText(body, "imageAlt", FIELD_LIMITS.alt);
  if (!imageAlt.ok) return imageAlt;
  const imageCaption = optionalText(body, "imageCaption", FIELD_LIMITS.caption);
  if (!imageCaption.ok) return imageCaption;
  let imageFocus: string | null = null;
  if (has(body, "imageFocus") && body.imageFocus !== null && body.imageFocus !== "") {
    imageFocus = normalizeFocus(body.imageFocus);
    if (imageFocus === null) return FAIL("imageFocus", 'imageFocus must look like "50% 20%".');
  }
  const category = text(body, "category", FIELD_LIMITS.category);
  if (!category.ok) return category;
  const tags = optionalText(body, "tags", FIELD_LIMITS.tags);
  if (!tags.ok) return tags;
  const galleryValue = gallery(body);
  if (!galleryValue.ok) return galleryValue;
  const status = oneOf(body, "status", FAMILY_POST_STATUSES);
  if (!status.ok) return status;
  const visibility = oneOf(body, "visibility", VISIBILITIES);
  if (!visibility.ok) return visibility;
  const visible = flag(body, "visible");
  if (!visible.ok) return visible;

  return {
    ok: true,
    value: {
      title: title.value,
      body: postBody.value ?? "",
      imageUrl,
      imageAlt: imageAlt.value ?? null,
      imageFocus,
      imageCaption: imageCaption.value ?? null,
      category: category.value ?? "",
      tags: tags.value ?? null,
      gallery: galleryValue.value ?? "[]",
      status: status.value ?? "draft",
      visibility: visibility.value ?? "private",
      visible: visible.value ?? true,
    },
  };
}

/**
 * The columns a family-story update writes. `ownerApproved` is never
 * accepted here: only the approve route changes it.
 */
export function familyPostUpdateData(body: Record<string, unknown>): Parsed<Record<string, unknown>> {
  const title = nonEmptyText(body, "title", 120);
  if (!title.ok) return title;
  const postBody = text(body, "body", 8000);
  if (!postBody.ok) return postBody;
  let imageUrl: string | null | undefined;
  if (has(body, "imageUrl")) {
    imageUrl = cleanUrl(body.imageUrl);
    if (imageUrl === undefined) return FAIL("imageUrl", "imageUrl must be a path on this site or an https:// address.");
  }
  const imageAlt = optionalText(body, "imageAlt", FIELD_LIMITS.alt);
  if (!imageAlt.ok) return imageAlt;
  const imageCaption = optionalText(body, "imageCaption", FIELD_LIMITS.caption);
  if (!imageCaption.ok) return imageCaption;
  let imageFocus: string | null | undefined;
  if (has(body, "imageFocus")) {
    imageFocus = null;
    if (body.imageFocus !== null && body.imageFocus !== "") {
      imageFocus = normalizeFocus(body.imageFocus);
      if (imageFocus === null) return FAIL("imageFocus", 'imageFocus must look like "50% 20%".');
    }
  }
  const category = text(body, "category", FIELD_LIMITS.category);
  if (!category.ok) return category;
  const tags = optionalText(body, "tags", FIELD_LIMITS.tags);
  if (!tags.ok) return tags;
  const galleryValue = gallery(body);
  if (!galleryValue.ok) return galleryValue;
  const status = oneOf(body, "status", FAMILY_POST_STATUSES);
  if (!status.ok) return status;
  const visibility = oneOf(body, "visibility", VISIBILITIES);
  if (!visibility.ok) return visibility;
  const visible = flag(body, "visible");
  if (!visible.ok) return visible;
  const sortOrder = wholeNumber(body, "sortOrder", 0, 100000);
  if (!sortOrder.ok) return sortOrder;

  return {
    ok: true,
    value: defined({
      title: title.value,
      body: postBody.value,
      imageUrl,
      imageAlt: imageAlt.value,
      imageFocus,
      imageCaption: imageCaption.value,
      category: category.value,
      tags: tags.value,
      gallery: galleryValue.value,
      status: status.value,
      visibility: visibility.value,
      visible: visible.value,
      sortOrder: sortOrder.value,
    }),
  };
}

/** A picture address for a family page or member, or undefined when invalid. */
export function familyImageUrl(value: unknown): string | null | undefined {
  return cleanUrl(value);
}

export type { CoverRatio };
