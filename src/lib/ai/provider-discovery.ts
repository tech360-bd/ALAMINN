/**
 * Discovery agent for free AI / messaging / email providers.
 *
 * The agent searches the web for new free tiers and turns the results into
 * review candidates. It never signs up for a service, never requests or stores
 * an API key, and never enables a provider. Every candidate starts as
 * `pending_review`. A person must verify the vendor's own pricing page and then
 * approve it (adding its key to the server environment).
 *
 * Search itself is injected, so the owner chooses the search backend and its
 * credentials. This module contains no network code.
 */

export type CandidateCategory = "llm" | "email" | "sms" | "speech" | "other";

export interface DiscoveryCandidate {
  name: string;
  url: string;
  category: CandidateCategory;
  claimedFreeTier: string;
  sourceUrl: string;
  foundAt: string;
  status: "pending_review";
  /** Set when sources disagree or the offer is time-limited. */
  caveat?: string;
}

export interface RawSearchHit {
  title: string;
  url: string;
  snippet: string;
}

export type SearchFn = (query: string) => Promise<RawSearchHit[]>;

/** Hits that look like resold or leaked keys. These are never candidates. */
const KEY_RESALE = /\bfree\s+(openai|claude|anthropic|chatgpt|gpt-4)\w*\s+(api\s+)?keys?\b|\bshared\s+(api\s+)?keys?\b|\bleaked\s+keys?\b/i;

const CATEGORY_HINTS: Array<[CandidateCategory, RegExp]> = [
  ["llm", /\b(llm|inference|model|gemini|groq|cerebras|openrouter|gpt-oss|llama)\b/i],
  ["email", /\b(e-?mails?|smtp|mail)\b/i],
  ["sms", /\b(sms|text message|texting)\b/i],
  ["speech", /\b(tts|stt|speech|voice|whisper)\b/i],
];

export function categorize(text: string): CandidateCategory {
  for (const [cat, re] of CATEGORY_HINTS) if (re.test(text)) return cat;
  return "other";
}

function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Converts raw search hits into candidates. Rejects non-HTTPS links, key-resale
 * pages, and hosts that are already known. Duplicates within one run are merged.
 */
export function ingestHits(
  hits: RawSearchHit[],
  opts: { knownHosts: Set<string>; foundAt: string },
): { candidates: DiscoveryCandidate[]; rejected: Array<{ url: string; reason: string }> } {
  const candidates: DiscoveryCandidate[] = [];
  const rejected: Array<{ url: string; reason: string }> = [];
  const seen = new Set<string>(opts.knownHosts);
  for (const hit of hits) {
    const text = `${hit.title} ${hit.snippet}`;
    const host = hostOf(hit.url);
    if (!host) {
      rejected.push({ url: hit.url, reason: "not an https URL" });
      continue;
    }
    if (KEY_RESALE.test(text)) {
      rejected.push({ url: hit.url, reason: "key-resale or leaked-key page" });
      continue;
    }
    if (seen.has(host)) {
      rejected.push({ url: hit.url, reason: "already known or duplicate" });
      continue;
    }
    seen.add(host);
    candidates.push({
      name: hit.title.slice(0, 120).trim(),
      url: `https://${host}/`,
      category: categorize(text),
      claimedFreeTier: hit.snippet.slice(0, 280).trim(),
      sourceUrl: hit.url,
      foundAt: opts.foundAt,
      status: "pending_review",
    });
  }
  return { candidates, rejected };
}

/** One discovery cycle over a list of queries. A failing query does not stop the cycle. */
export async function runDiscoveryCycle(input: {
  queries: string[];
  search: SearchFn;
  knownHosts: Set<string>;
  now?: Date;
}): Promise<{ candidates: DiscoveryCandidate[]; rejected: Array<{ url: string; reason: string }>; failedQueries: string[] }> {
  const foundAt = (input.now ?? new Date()).toISOString();
  const all: RawSearchHit[] = [];
  const failedQueries: string[] = [];
  for (const q of input.queries) {
    try {
      all.push(...(await input.search(q)));
    } catch {
      failedQueries.push(q);
    }
  }
  const { candidates, rejected } = ingestHits(all, { knownHosts: input.knownHosts, foundAt });
  return { candidates, rejected, failedQueries };
}
