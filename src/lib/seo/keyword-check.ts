/**
 * Keyword check for one page.
 * -------------------------------------------------------------------
 * Looks for a target phrase in the places a search engine reads first:
 * title, meta description, H1, opening words, URL and subheadings, and
 * reports how often it occurs. Pure and key-free — it reads the HTML the
 * caller already fetched. The density figures are heuristics for spotting
 * thin or stuffed copy, not a ranking prediction.
 */

import type { SeoCheck } from "@/lib/kits/seo";

export const KEYWORD_MAX_CHARS = 80;
export const KEYWORD_DENSITY_HIGH = 3; // percent
export const KEYWORD_DENSITY_LOW = 0.5; // percent
const LEAD_WORDS = 100;

export interface KeywordCheckResult {
  checks: SeoCheck[];
  score: number;
  summary: string;
  occurrences: number;
  wordCount: number;
  /** Occurrences as a percentage of the page's words. */
  density: number;
}

function decode(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, code: string) =>
      String.fromCodePoint(Number(code)),
    );
}

function textOf(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function countPhrase(haystack: string, phrase: string): number {
  if (!phrase) return 0;
  let count = 0;
  let index = haystack.indexOf(phrase);
  while (index !== -1) {
    count += 1;
    index = haystack.indexOf(phrase, index + phrase.length);
  }
  return count;
}

function check(
  id: string,
  label: string,
  status: SeoCheck["status"],
  weight: number,
  detail: string,
): SeoCheck {
  return { id, label, status, detail, weight };
}

/** Normalise a phrase for matching: lower-case, punctuation to spaces, single spaces. */
export function normaliseKeyword(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Check `keyword` against `html`. `path` is the site-relative URL of the
 * page, used for the URL check.
 */
export function checkKeyword(
  html: string,
  path: string,
  keyword: string,
): KeywordCheckResult {
  const phrase = normaliseKeyword(keyword);
  if (!phrase) throw new Error("Enter a keyword or phrase to check.");
  if (phrase.length > KEYWORD_MAX_CHARS) {
    throw new Error(`Keep the phrase under ${KEYWORD_MAX_CHARS} characters.`);
  }

  const title = collapse(
    decode(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""),
  );
  const descriptionTag = (html.match(/<meta\b[^>]*>/gi) ?? []).find((tag) =>
    /\bname\s*=\s*["']description["']/i.test(tag),
  );
  const description = collapse(
    decode(
      descriptionTag?.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1] ?? "",
    ),
  );
  const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) =>
    textOf(m[1]),
  );
  const subheadings = [...html.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi)]
    .map((m) => textOf(m[1]))
    .join(" ");
  const bodyHtml = html
    .replace(/<head\b[\s\S]*?<\/head>/gi, " ")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ");
  // Match on normalised text so "higher-study", "Higher Study" and
  // "higher  study" all count as the same phrase.
  const bodyText = normaliseKeyword(textOf(bodyHtml));
  const words = bodyText.match(/[\p{L}\p{N}]+/gu) ?? [];
  const wordCount = words.length;
  const lead = words.slice(0, LEAD_WORDS).join(" ");
  const occurrences = countPhrase(bodyText, phrase);
  const density = wordCount > 0 ? (occurrences / wordCount) * 100 : 0;

  const lower = (value: string) => normaliseKeyword(value);
  const rawPath = path.split("?")[0];
  let decodedPath = rawPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    /* a malformed escape sequence is matched as typed */
  }
  const urlText = normaliseKeyword(decodedPath.replace(/[-_/]+/g, " "));

  const checks: SeoCheck[] = [
    check(
      "keyword-title",
      "Phrase in the page title",
      lower(title).includes(phrase) ? "pass" : "fail",
      3,
      title ? `Title: ${title}` : "The page has no title tag.",
    ),
    check(
      "keyword-description",
      "Phrase in the meta description",
      !description
        ? "fail"
        : lower(description).includes(phrase)
          ? "pass"
          : "warn",
      2,
      !description
        ? "The page has no meta description."
        : lower(description).includes(phrase)
          ? "The description mentions the phrase."
          : "The description does not mention the phrase. Rewrite it for the reader, not the checker.",
    ),
    check(
      "keyword-h1",
      "Phrase in the main heading",
      h1s.length === 0
        ? "fail"
        : h1s.some((h) => lower(h).includes(phrase))
          ? "pass"
          : "warn",
      3,
      h1s.length === 0 ? "The page has no H1." : `H1: ${h1s.join(" | ")}`,
    ),
    check(
      "keyword-lead",
      `Phrase in the first ${LEAD_WORDS} words`,
      lead.includes(phrase) ? "pass" : "warn",
      2,
      lead.includes(phrase)
        ? "The phrase appears in the opening paragraph."
        : "The phrase does not appear in the opening paragraph.",
    ),
    check(
      "keyword-url",
      "Phrase in the URL",
      urlText.includes(phrase) ? "pass" : "warn",
      1,
      `URL: ${path}`,
    ),
    check(
      "keyword-headings",
      "Phrase in a subheading",
      lower(subheadings).includes(phrase) ? "pass" : "warn",
      1,
      lower(subheadings).includes(phrase)
        ? "An H2 or H3 mentions the phrase."
        : "No H2 or H3 mentions the phrase.",
    ),
    check(
      "keyword-density",
      "Occurrence rate",
      occurrences === 0
        ? "fail"
        : density > KEYWORD_DENSITY_HIGH
          ? "warn"
          : density >= KEYWORD_DENSITY_LOW
            ? "pass"
            : "warn",
      2,
      occurrences === 0
        ? "The phrase does not appear in the page body."
        : `${occurrences} occurrence${occurrences === 1 ? "" : "s"} in ${wordCount} words (${density.toFixed(1)}%). ${
            density > KEYWORD_DENSITY_HIGH
              ? "That is high enough to read as repetition."
              : density < KEYWORD_DENSITY_LOW
                ? "The phrase is barely present."
                : "Within the usual range for natural copy."
          }`,
    ),
  ];

  const total = checks.reduce((sum, c) => sum + c.weight, 0);
  const earned = checks.reduce(
    (sum, c) =>
      sum +
      (c.status === "pass"
        ? c.weight
        : c.status === "warn"
          ? c.weight * 0.5
          : 0),
    0,
  );
  const score = Math.round((earned / total) * 100);
  const passed = checks.filter((c) => c.status === "pass").length;

  return {
    checks,
    score,
    summary: `Keyword check for "${phrase}": ${passed}/${checks.length} checks passed. Heuristic on-page check; not a ranking prediction.`,
    occurrences,
    wordCount,
    density,
  };
}
