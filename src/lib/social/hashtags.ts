/**
 * Hashtag suggestions from the words in a draft post.
 * -------------------------------------------------------------------
 * Rule-based and key-free: no AI call, no trend data, no network. The
 * suggestions come only from the words the author wrote, so they are
 * relevant by construction and never claim what is "trending".
 */

export const HASHTAG_PLATFORMS = [
  "linkedin",
  "instagram",
  "facebook",
  "x",
  "tiktok",
  "youtube",
] as const;

export type HashtagPlatform = (typeof HASHTAG_PLATFORMS)[number];

/**
 * Recommended maximum per post. These are editorial recommendations, not
 * platform rules — the limits platforms enforce change, so the note tells
 * the author to check the current one.
 */
export const PLATFORM_LIMITS: Record<
  HashtagPlatform,
  { max: number; note: string }
> = {
  linkedin: { max: 5, note: "Recommended for LinkedIn: up to 5 focused tags." },
  instagram: {
    max: 15,
    note: "Recommended for Instagram: 10–15 relevant tags.",
  },
  facebook: { max: 5, note: "Recommended for Facebook: 3–5 tags." },
  x: {
    max: 3,
    note: "Recommended for X: 1–3 tags so the post stays readable.",
  },
  tiktok: { max: 6, note: "Recommended for TikTok: a few specific tags." },
  youtube: { max: 5, note: "Recommended for YouTube: a small, exact set." },
};

const SHORT_TERMS = new Set([
  "ai",
  "uk",
  "us",
  "eu",
  "phd",
  "mba",
  "crm",
  "seo",
  "sop",
  "pte",
  "ielts",
  "gre",
  "gmat",
  "toefl",
  "cv",
  "hr",
  "pr",
  "b2b",
  "b2c",
  "qa",
  "ui",
  "ux",
  "api",
  "saas",
  "llm",
  "gso",
  "aeo",
  "aso",
  "kpi",
  "roi",
]);

const STOPWORDS = new Set([
  "a",
  "about",
  "above",
  "after",
  "again",
  "against",
  "all",
  "also",
  "am",
  "an",
  "and",
  "any",
  "are",
  "as",
  "at",
  "be",
  "because",
  "been",
  "before",
  "being",
  "below",
  "between",
  "both",
  "but",
  "by",
  "can",
  "could",
  "did",
  "do",
  "does",
  "doing",
  "down",
  "during",
  "each",
  "few",
  "for",
  "from",
  "further",
  "get",
  "gets",
  "got",
  "had",
  "has",
  "have",
  "having",
  "he",
  "her",
  "here",
  "hers",
  "him",
  "his",
  "how",
  "i",
  "if",
  "in",
  "into",
  "is",
  "it",
  "its",
  "just",
  "let",
  "like",
  "may",
  "me",
  "might",
  "more",
  "most",
  "must",
  "my",
  "need",
  "no",
  "nor",
  "not",
  "now",
  "of",
  "off",
  "on",
  "once",
  "one",
  "only",
  "or",
  "other",
  "our",
  "ours",
  "out",
  "over",
  "own",
  "same",
  "she",
  "should",
  "so",
  "some",
  "such",
  "than",
  "that",
  "the",
  "their",
  "theirs",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "those",
  "through",
  "to",
  "too",
  "under",
  "until",
  "up",
  "use",
  "used",
  "using",
  "very",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "while",
  "who",
  "whom",
  "why",
  "will",
  "with",
  "would",
  "you",
  "your",
  "yours",
  // generic social filler
  "post",
  "link",
  "click",
  "today",
  "new",
  "great",
  "good",
  "best",
  "read",
  "see",
  "check",
  "learn",
  "want",
  "know",
  "think",
  "make",
  "made",
  "way",
  "time",
  "year",
  "years",
  "day",
  "week",
  "month",
  "people",
  "thing",
  "things",
  "really",
  "still",
  "every",
  "many",
  "much",
  "well",
  "back",
  "even",
  "still",
  "going",
  "come",
  "take",
]);

const MAX_HASHTAG_CHARS = 40;
const MAX_INPUT_CHARS = 5_160; // postSchema: title 160 + body 5000
const TITLE_WEIGHT = 3;

export interface HashtagInput {
  title: string;
  body?: string;
  platform: HashtagPlatform;
  /** Overrides the recommended maximum (capped at 30). */
  limit?: number;
}

export interface HashtagResult {
  hashtags: string[];
  /** Tags the author already typed in the draft. */
  alreadyPresent: string[];
  notes: string[];
  wordCount: number;
}

function normalise(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, " ");
}

function tokens(value: string): string[] {
  return normalise(value).match(/[a-z0-9][a-z0-9'+-]*/g) ?? [];
}

function isSignificant(token: string): boolean {
  if (token.length > 30) return false;
  if (/^\d+$/.test(token)) return false;
  if (STOPWORDS.has(token)) return false;
  return token.length >= 3 || SHORT_TERMS.has(token);
}

/** One word stays lower-case; a phrase becomes PascalCase so it stays readable. */
function formatTag(words: string[]): string {
  if (words.length === 1) return `#${words[0]}`;
  return (
    "#" + words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("")
  );
}

/** Tokens per clause. Punctuation and line breaks end a phrase. */
function clauses(value: string): string[][] {
  return normalise(value)
    .split(/[.,;:!?()[\]"'/\\|\n\r\t]+/)
    .map((part) => tokens(part))
    .filter((part) => part.length > 0);
}

interface Candidate {
  words: string[];
  score: number;
  firstSeen: number;
}

/**
 * Suggest hashtags for a draft. Words in the title count three times. A
 * word or two-word phrase qualifies when it is in the title or repeats in
 * the body; a word that belongs to a qualifying phrase is not offered on
 * its own. Tags already typed in the draft are left alone.
 */
export function generateHashtags(input: HashtagInput): HashtagResult {
  const title = input.title ?? "";
  const body = input.body ?? "";
  const platform = input.platform;
  const notes: string[] = [];

  if (!HASHTAG_PLATFORMS.includes(platform)) {
    throw new Error("Choose a supported platform.");
  }
  if (title.length + body.length > MAX_INPUT_CHARS) {
    throw new Error(
      "The draft is too long. Shorten it to 5,000 characters or fewer.",
    );
  }

  const limit = Math.max(
    1,
    Math.min(input.limit ?? PLATFORM_LIMITS[platform].max, 30),
  );
  const existing = new Set(
    [...`${title} ${body}`.matchAll(/#([A-Za-z0-9_+-]+)/g)].map((m) =>
      m[1].toLowerCase(),
    ),
  );

  const singles = new Map<string, Candidate>();
  const pairs = new Map<string, Candidate>();
  let order = 0;
  let wordCount = 0;

  const scan = (value: string, weight: number) => {
    for (const token of tokens(value)) {
      wordCount += 1;
      if (!isSignificant(token)) continue;
      const current = singles.get(token);
      if (current) current.score += weight;
      else
        singles.set(token, {
          words: [token],
          score: weight,
          firstSeen: order++,
        });
    }
    for (const part of clauses(value)) {
      for (let i = 0; i + 1 < part.length; i += 1) {
        // Only words that touch in the text form a phrase: "study in the UK"
        // is not "study UK".
        if (!isSignificant(part[i]) || !isSignificant(part[i + 1])) continue;
        const key = `${part[i]} ${part[i + 1]}`;
        const current = pairs.get(key);
        if (current) current.score += weight;
        else
          pairs.set(key, {
            words: [part[i], part[i + 1]],
            score: weight,
            firstSeen: order++,
          });
      }
    }
  };

  scan(title, TITLE_WEIGHT);
  scan(body, 1);

  // A word or phrase must be in the title or repeat in the body.
  const phrases = [...pairs.values()].filter((c) => c.score >= 2);
  // A word that is part of a qualifying phrase is not suggested on its own.
  const covered = new Set(phrases.flatMap((c) => c.words));
  const candidates: Candidate[] = [
    ...[...singles.values()].filter(
      (c) => c.score >= 2 && !covered.has(c.words[0]),
    ),
    ...phrases,
  ]
    .filter((c) => formatTag(c.words).length <= MAX_HASHTAG_CHARS + 1)
    .filter((c) => !existing.has(formatTag(c.words).slice(1).toLowerCase()))
    .sort((a, b) => b.score - a.score || a.firstSeen - b.firstSeen);

  const hashtags: string[] = [];
  const used = new Set<string>();
  for (const candidate of candidates) {
    if (hashtags.length >= limit) break;
    const tag = formatTag(candidate.words);
    const key = tag.toLowerCase();
    if (used.has(key)) continue;
    used.add(key);
    hashtags.push(tag);
  }

  if (hashtags.length === 0) {
    notes.push(
      existing.size > 0
        ? "The draft already carries hashtags and no other distinctive words stood out."
        : "No distinctive words found. Write the post first, then generate tags.",
    );
  } else {
    notes.push(PLATFORM_LIMITS[platform].note);
    notes.push("Check the platform's current hashtag limit before publishing.");
  }

  return {
    hashtags,
    alreadyPresent: [...existing].map((tag) => `#${tag}`),
    notes,
    wordCount,
  };
}
