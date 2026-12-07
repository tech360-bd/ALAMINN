/**
 * UTM campaign-link builder for the site's own pages.
 * -------------------------------------------------------------------
 * Normalises the five standard UTM values, replaces any UTM parameters
 * already on the URL instead of duplicating them, and refuses links that
 * point anywhere but alaminn.info. Pure and key-free.
 */

import { SITE_URL } from "@/lib/seo/page-metadata";

export const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;
export type UtmKey = (typeof UTM_KEYS)[number];

export const UTM_MAX_VALUE_CHARS = 100;

export class UtmError extends Error {}

export interface UtmInput {
  /** Site-relative path ("/about") or an absolute http(s) URL on alaminn.info. */
  url: string;
  source: string;
  medium: string;
  campaign: string;
  content?: string;
  term?: string;
}

export interface UtmResult {
  url: string;
  params: Partial<Record<UtmKey, string>>;
  notes: string[];
}

function siteHost(): string {
  return new URL(SITE_URL).hostname.replace(/^www\./, "");
}

/**
 * Lower-case, spaces to hyphens, only [a-z0-9._-] kept, repeated hyphens
 * collapsed, capped at 100 characters.
 */
export function normaliseUtmValue(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, UTM_MAX_VALUE_CHARS);
}

function resolveSiteUrl(input: string): URL {
  const value = input.trim();
  if (!value) throw new UtmError("Enter the page to link to.");
  if (/[\\\r\n]/.test(value))
    throw new UtmError("The link contains characters that are not allowed.");

  if (value.startsWith("/")) {
    if (value.startsWith("//"))
      throw new UtmError(
        "Enter a path on this site, starting with a single slash.",
      );
    return new URL(value, SITE_URL);
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new UtmError(
      "Enter a path on this site (for example /about) or a full https://alaminn.info link.",
    );
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new UtmError("Only http(s) links can be tagged.");
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const allowed = siteHost();
  if (host !== allowed && !host.endsWith(`.${allowed}`)) {
    throw new UtmError(`Only links to ${allowed} pages can be tagged here.`);
  }
  return parsed;
}

/** Build the tagged URL. Throws UtmError with a message for the UI. */
export function buildUtmUrl(input: UtmInput): UtmResult {
  const url = resolveSiteUrl(input.url);
  const notes: string[] = [];

  const required: [UtmKey, string][] = [
    ["utm_source", input.source],
    ["utm_medium", input.medium],
    ["utm_campaign", input.campaign],
  ];
  const optional: [UtmKey, string | undefined][] = [
    ["utm_content", input.content],
    ["utm_term", input.term],
  ];

  const params: Partial<Record<UtmKey, string>> = {};
  let changed = false;
  for (const [key, raw] of [...required, ...optional]) {
    const value = normaliseUtmValue(raw ?? "");
    if (!value) {
      if (required.some(([k]) => k === key)) {
        throw new UtmError(
          `${key.replace("utm_", "")} is required (letters, numbers, hyphens, underscores or dots).`,
        );
      }
      continue;
    }
    if (value !== (raw ?? "").trim()) changed = true;
    params[key] = value;
  }

  const hadUtm = UTM_KEYS.some((key) => url.searchParams.has(key));
  for (const key of UTM_KEYS) url.searchParams.delete(key);
  for (const [key, value] of Object.entries(params) as [UtmKey, string][]) {
    url.searchParams.set(key, value);
  }

  if (hadUtm)
    notes.push(
      "UTM parameters already on the link were replaced, not duplicated.",
    );
  if (changed) notes.push("Values were lower-cased and spaces became hyphens.");
  if (url.protocol === "http:")
    notes.push("This is an http:// link. Use https:// for public links.");

  return { url: url.toString(), params, notes };
}
