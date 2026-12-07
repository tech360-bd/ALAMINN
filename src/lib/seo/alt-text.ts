/**
 * Image alt-text checks.
 * -------------------------------------------------------------------
 * Rule-based and key-free. `checkAltText` scores one value; `auditAltText`
 * summarises a list of media rows. The rules are the common accessibility
 * and SEO guidance: describe the image, do not start with "image of", do
 * not repeat the file name, keep it short enough to be read aloud.
 */

export type AltStatus = "pass" | "warn" | "fail";

export interface AltCheckResult {
  status: AltStatus;
  issues: string[];
}

export interface AltAuditRow {
  id: string;
  filename: string;
  url: string;
  altText: string | null;
}

export interface AltAuditEntry extends AltAuditRow {
  status: AltStatus;
  issues: string[];
}

export interface AltAuditSummary {
  total: number;
  pass: number;
  warn: number;
  fail: number;
  rows: AltAuditEntry[];
}

/** Longest alt text a screen reader is likely to announce without cutting off. */
export const ALT_MAX_CHARS = 125;
export const ALT_MIN_CHARS = 5;

const REDUNDANT_PREFIX =
  /^(an?\s+)?(image|photo|picture|photograph|graphic|icon|screenshot|screen shot|illustration|logo)\s+(of|showing|with|for)\b/i;
const FILE_EXTENSION = /\.(jpe?g|png|gif|webp|avif|svg|bmp|tiff?|ico)$/i;

function baseName(filename: string): string {
  return filename.replace(/^.*[\\/]/, "").replace(FILE_EXTENSION, "");
}

/**
 * Score one alt value. An empty value fails unless the caller marks the
 * image decorative, in which case an empty alt is the correct markup.
 */
export function checkAltText(
  alt: string | null | undefined,
  options: { filename?: string | null; decorative?: boolean } = {},
): AltCheckResult {
  const value = (alt ?? "").trim();
  const issues: string[] = [];
  let failed = false;
  const fail = (issue: string) => {
    failed = true;
    issues.push(issue);
  };

  if (!value) {
    if (options.decorative) {
      return {
        status: "pass",
        issues: ["Decorative image: an empty alt is correct."],
      };
    }
    return {
      status: "fail",
      issues: ["Missing alt text. Describe what the image shows."],
    };
  }

  if (options.decorative) {
    issues.push(
      "Marked decorative but has alt text. Decorative images should use an empty alt.",
    );
  }
  if (REDUNDANT_PREFIX.test(value)) {
    issues.push(
      'Starts with "image of" or similar. A screen reader already says it is an image.',
    );
  }
  if (FILE_EXTENSION.test(value)) {
    fail("Alt text is a file name. Describe the image instead.");
  } else if (options.filename) {
    const base = baseName(options.filename).trim();
    if (base && base.length > 2 && value.toLowerCase() === base.toLowerCase()) {
      fail("Alt text repeats the file name. Describe the image instead.");
    }
  }
  if (value.length > ALT_MAX_CHARS) {
    issues.push(
      `${value.length} characters. Keep alt text under ${ALT_MAX_CHARS} where possible.`,
    );
  }
  if (value.length < ALT_MIN_CHARS) {
    issues.push(
      "Very short. Say what the image shows, not just that it exists.",
    );
  }
  if (
    value === value.toUpperCase() &&
    /[a-z]/i.test(value) &&
    value.length > 8
  ) {
    issues.push("Written in capitals. Use normal sentence case.");
  }
  if (value.length > 20 && !/\s/.test(value)) {
    fail(
      "No spaces: this looks like a file name or a slug, not a description.",
    );
  }
  const words = value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const repeated = words.filter(
    (word) => word.length > 3 && words.filter((w) => w === word).length > 3,
  );
  if (repeated.length > 0 || (value.match(/,/g)?.length ?? 0) > 5) {
    issues.push(
      "Repeats words or lists many terms. That reads as keyword stuffing.",
    );
  }

  const status: AltStatus = failed
    ? "fail"
    : issues.length > 0
      ? "warn"
      : "pass";
  return { status, issues };
}

/** Summarise a list of media rows; rows needing attention come first. */
export function auditAltText(rows: AltAuditRow[]): AltAuditSummary {
  const entries: AltAuditEntry[] = rows.map((row) => {
    const { status, issues } = checkAltText(row.altText, {
      filename: row.filename,
    });
    return { ...row, status, issues };
  });
  const rank: Record<AltStatus, number> = { fail: 0, warn: 1, pass: 2 };
  entries.sort(
    (a, b) =>
      rank[a.status] - rank[b.status] || a.filename.localeCompare(b.filename),
  );
  return {
    total: entries.length,
    pass: entries.filter((e) => e.status === "pass").length,
    warn: entries.filter((e) => e.status === "warn").length,
    fail: entries.filter((e) => e.status === "fail").length,
    rows: entries,
  };
}
