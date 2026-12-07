/**
 * Admin writers for projects.
 * ----------------------------
 * One place turns an admin request body into the values a project row may
 * hold. A create needs the four identifying fields; an update writes only
 * the keys the request actually sent, so a partial save never clears a
 * field the caller did not mention.
 *
 * New rows keep the defaults the projects console has always used: planned,
 * public, not featured, unverified evidence, public confidentiality.
 */
import {
  cleanSlug,
  cleanText,
  cleanUrl,
  FIELD_LIMITS,
} from "@/lib/journal/fields";
import { normalizeFocus } from "@/lib/journal/visibility";
import {
  cleanDate,
  cleanProjectGallery,
  COVER_RATIOS,
  isOneOf,
  PROJECT_CATEGORIES,
  PROJECT_CONFIDENTIALITIES,
  PROJECT_EVIDENCE_STATUSES,
  PROJECT_LIMITS,
  PROJECT_STATUSES,
  PROJECT_VISIBILITIES,
} from "./fields";

export type ProjectParse =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string; fields: string[] };

type Body = Record<string, unknown>;

/** Long case-study texts: blank means "not written". */
const LONG_TEXT_FIELDS = [
  "objectives",
  "businessProblem",
  "solution",
  "architecture",
  "modules",
  "workflows",
  "outputs",
  "outcomes",
  "challenges",
  "roadmap",
  "responsibilities",
] as const;

const ENUM_FIELDS = {
  status: PROJECT_STATUSES,
  visibility: PROJECT_VISIBILITIES,
  evidenceStatus: PROJECT_EVIDENCE_STATUSES,
  confidentiality: PROJECT_CONFIDENTIALITIES,
} as const;

const DATE_FIELDS = ["startDate", "endDate"] as const;

/** A picture and the columns that describe how it is shown. */
interface PictureColumns {
  url: string;
  alt: string;
  focus?: string;
  caption?: string;
  ratio?: string;
}

const PICTURES: PictureColumns[] = [
  {
    url: "coverMedia",
    alt: "coverAlt",
    focus: "coverFocus",
    caption: "coverCaption",
    ratio: "coverRatio",
  },
  {
    url: "heroImage",
    alt: "heroAlt",
    focus: "heroFocus",
    caption: "heroCaption",
    ratio: "heroRatio",
  },
  { url: "heroMobileImage", alt: "heroMobileAlt" },
];

const CREATE_DEFAULTS: Record<string, unknown> = {
  fullDescription: "",
  status: "planned",
  visibility: "public",
  featured: false,
  evidenceStatus: "unverified",
  confidentiality: "public",
};

function fail(fields: string[]): ProjectParse {
  return {
    ok: false,
    error: `Please check: ${fields.join(", ")}.`,
    fields,
  };
}

function has(body: Body, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

/**
 * Read the project fields a request body carries.
 *
 * `mode: "create"` fills in the defaults for absent keys; `mode: "update"`
 * returns only the keys the body sent.
 */
function readProject(body: Body, mode: "create" | "update"): ProjectParse {
  const data: Record<string, unknown> = {};
  const bad: string[] = [];
  const write = (key: string, value: unknown) => {
    data[key] = value;
  };
  /** Should this key be read at all? */
  const wanted = (key: string) => mode === "create" || has(body, key);

  // ── identifying text ────────────────────────────────────────────────
  for (const key of ["name", "slug", "category", "shortDescription"] as const) {
    if (!wanted(key)) continue;
    const value = body[key];
    if (typeof value !== "string" || !value.trim()) {
      bad.push(key);
      continue;
    }
    if (key === "slug") {
      const slug = cleanSlug(value);
      if (!slug) bad.push(key);
      else write(key, slug);
      continue;
    }
    if (key === "category") {
      const category = cleanText(value, PROJECT_LIMITS.category);
      if (!category || !isOneOf(PROJECT_CATEGORIES, category)) bad.push(key);
      else write(key, category);
      continue;
    }
    const max = key === "name" ? PROJECT_LIMITS.name : PROJECT_LIMITS.shortDescription;
    const text = cleanText(value, max);
    if (!text) bad.push(key);
    else write(key, text);
  }
  if (bad.length) return fail(bad);

  // ── optional short text ─────────────────────────────────────────────
  for (const [key, max] of [
    ["subtitle", PROJECT_LIMITS.subtitle],
    ["technologies", PROJECT_LIMITS.technologies],
    ["approvedRole", PROJECT_LIMITS.role],
  ] as const) {
    if (!wanted(key)) continue;
    const value = body[key];
    if (value == null || value === "") {
      write(key, null);
      continue;
    }
    const text = cleanText(value, max);
    if (text === null) bad.push(key);
    else write(key, text || null);
  }

  // ── full description (never null) ───────────────────────────────────
  if (wanted("fullDescription")) {
    const value = body.fullDescription;
    if (value == null || value === "") {
      write("fullDescription", "");
    } else {
      const text = cleanText(value, PROJECT_LIMITS.longText);
      if (text === null) bad.push("fullDescription");
      else write("fullDescription", text);
    }
  }

  // ── long case-study text ────────────────────────────────────────────
  for (const key of LONG_TEXT_FIELDS) {
    if (!wanted(key)) continue;
    const value = body[key];
    if (value == null || value === "") {
      write(key, null);
      continue;
    }
    const text = cleanText(value, PROJECT_LIMITS.longText);
    if (text === null) bad.push(key);
    else write(key, text || null);
  }

  // ── approved live address ───────────────────────────────────────────
  if (wanted("approvedUrl")) {
    const url = cleanUrl(body.approvedUrl);
    if (url === undefined) bad.push("approvedUrl");
    else write("approvedUrl", url);
  }

  // ── lists ───────────────────────────────────────────────────────────
  for (const [key, list] of Object.entries(ENUM_FIELDS)) {
    if (!wanted(key)) continue;
    const value = body[key];
    if (value == null || value === "") {
      if (mode === "create") write(key, CREATE_DEFAULTS[key]);
      else bad.push(key);
      continue;
    }
    if (!isOneOf(list, value)) bad.push(key);
    else write(key, value);
  }

  // ── featured ────────────────────────────────────────────────────────
  if (wanted("featured")) {
    if (mode === "create") write("featured", body.featured === true);
    else if (typeof body.featured !== "boolean") bad.push("featured");
    else write("featured", body.featured);
  }

  // ── dates ───────────────────────────────────────────────────────────
  for (const key of DATE_FIELDS) {
    if (!wanted(key)) continue;
    const date = cleanDate(body[key]);
    if (date === undefined) bad.push(key);
    else write(key, date);
  }

  // ── pictures ────────────────────────────────────────────────────────
  for (const picture of PICTURES) {
    const keys = [picture.url, picture.alt, picture.focus, picture.caption, picture.ratio].filter(
      (key): key is string => typeof key === "string",
    );
    if (!keys.some((key) => wanted(key))) continue;
    const values: Record<string, unknown> = {};
    for (const key of keys) {
      if (!wanted(key)) continue;
      const value = body[key];
      if (key === picture.url) {
        const url = cleanUrl(value);
        if (url === undefined) bad.push(key);
        else values[key] = url;
        continue;
      }
      if (value == null || value === "") {
        values[key] = null;
        continue;
      }
      if (key === picture.alt || key.endsWith("Alt")) {
        const text = cleanText(value, FIELD_LIMITS.alt);
        if (text === null) bad.push(key);
        else values[key] = text || null;
        continue;
      }
      if (key.endsWith("Focus")) {
        const focus = normalizeFocus(value);
        if (focus === null) bad.push(key);
        else values[key] = focus;
        continue;
      }
      if (key.endsWith("Caption")) {
        const text = cleanText(value, FIELD_LIMITS.caption);
        if (text === null) bad.push(key);
        else values[key] = text || null;
        continue;
      }
      // ratio
      if (typeof value !== "string" || !(COVER_RATIOS as readonly string[]).includes(value)) {
        bad.push(key);
      } else {
        values[key] = value;
      }
    }
    Object.assign(data, values);
  }

  // ── gallery ─────────────────────────────────────────────────────────
  if (wanted("galleryItems")) {
    const gallery = cleanProjectGallery(body.galleryItems);
    if (!gallery.ok) bad.push(gallery.field);
    else write("galleryItems", gallery.value);
  }

  if (bad.length) return fail(bad);
  return { ok: true, data };
}

/** A new project. `name`, `slug`, `category` and `shortDescription` are required. */
export function parseProjectCreate(body: Body): ProjectParse {
  const parsed = readProject(body, "create");
  if (!parsed.ok) return parsed;
  return { ok: true, data: { ...CREATE_DEFAULTS, ...parsed.data } };
}

/** A change to an existing project: only the keys the body sent are written. */
export function parseProjectUpdate(body: Body): ProjectParse {
  return readProject(body, "update");
}
