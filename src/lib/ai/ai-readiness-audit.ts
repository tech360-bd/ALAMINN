/**
 * Zero-key AI-readiness audit.
 *
 * Scores how ready a public domain is for AI crawlers and answer engines:
 * robots.txt bot access, structured data (JSON-LD), llms.txt, meta basics,
 * and sitemap. Deterministic and key-free — no LLM calls, no spend.
 *
 * Concept adapted from Optifeed Radar (MIT, commit 2e0af8990de6,
 * https://github.com/optifeed/optifeed-radar) — see
 * docs/agent-skills/SOURCES.md and docs/agent-skills/licenses/.
 * This is an independent re-implementation in ALAMINN's style; the
 * published category weights are Radar's auditable starting point.
 */

export const AI_READINESS_WEIGHTS = [
  { id: "robots", label: "AI crawler access", weight: 40 },
  { id: "structured", label: "Structured data", weight: 25 },
  { id: "llms", label: "llms.txt", weight: 15 },
  { id: "meta", label: "Meta basics", weight: 15 },
  { id: "sitemap", label: "Sitemap", weight: 5 },
] as const;

export type AiReadinessCategoryId = (typeof AI_READINESS_WEIGHTS)[number]["id"];

export interface AiReadinessFinding {
  severity: "error" | "warn" | "info";
  category: AiReadinessCategoryId;
  message: string;
}

export interface AiReadinessInput {
  domain: string;
  robotsTxt: string | null;
  llmsTxt: string | null;
  llmsFullTxt: string | null;
  homepageHtml: string | null;
  sitemapXml: string | null;
}

export interface AiReadinessCategoryScore {
  id: AiReadinessCategoryId;
  label: string;
  weight: number;
  earned: number;
}

export interface AiReadinessReport {
  domain: string;
  score: number;
  categories: AiReadinessCategoryScore[];
  findings: AiReadinessFinding[];
  checkedAt: string;
}

const TRACKED_BOTS = [
  "GPTBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-User",
  "PerplexityBot",
  "Google-Extended",
  "CCBot",
] as const;

const MAX_FETCH_BYTES = 262_144;
const FETCH_TIMEOUT_MS = 8_000;

/**
 * Accepts a bare domain or a URL, returns the bare hostname, or null when
 * the input is not a plausible public domain (IP literals, credentials,
 * paths with traversal, etc. are rejected — this feeds server-side fetch).
 */
export function normalizeAuditDomain(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 253) return null;
  let host = trimmed.toLowerCase();
  if (/^https?:\/\//i.test(host)) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  host = host.replace(/^www\./, "");
  // Public domain shape only: labels + a letter TLD. This deliberately
  // rejects IP literals and anything that could aim the fetcher at a
  // private/internal address.
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) {
    return null;
  }
  return host;
}

function botBlocking(robotsTxt: string): Map<string, boolean> {
  const blocked = new Map<string, boolean>(TRACKED_BOTS.map((b) => [b, false]));
  const groups = robotsTxt.split(/^\s*$/m);
  for (const group of groups) {
    const agents = [...group.matchAll(/user-agent:\s*([^\s]+)/gi)].map((m) =>
      m[1].trim().toLowerCase(),
    );
    if (agents.length === 0) continue;
    const disallowRoot = /disallow:\s*\/\s*(?:\n|$)/i.test(group);
    for (const bot of TRACKED_BOTS) {
      // Bot-specific groups override wildcard groups in robots.txt
      // semantics, so only an explicit bot group with "Disallow: /"
      // counts as blocking that bot.
      if (disallowRoot && agents.includes(bot.toLowerCase())) {
        blocked.set(bot, true);
      }
    }
  }
  return blocked;
}

function jsonLdTypes(html: string): Set<string> {
  const types = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const t = obj["@type"];
    for (const one of Array.isArray(t) ? t : [t]) {
      if (typeof one === "string" && one.trim()) types.add(one.trim());
    }
    const graph = obj["@graph"];
    if (Array.isArray(graph)) graph.forEach(visit);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(m[1]));
    } catch {
      /* malformed JSON-LD block: contributes no types */
    }
  }
  return types;
}

export function scoreAiReadiness(
  input: AiReadinessInput,
  checkedAt: string,
): AiReadinessReport {
  const findings: AiReadinessFinding[] = [];
  const categories: AiReadinessCategoryScore[] = [];
  const weightOf = (id: AiReadinessCategoryId) =>
    AI_READINESS_WEIGHTS.find((w) => w.id === id)!.weight;
  const push = (
    id: AiReadinessCategoryId,
    earned: number,
    newFindings: AiReadinessFinding[],
  ) => {
    categories.push({ id, label: AI_READINESS_WEIGHTS.find((w) => w.id === id)!.label, weight: weightOf(id), earned });
    findings.push(...newFindings);
  };

  // ── robots (40) ──────────────────────────────────────────────────────
  if (!input.robotsTxt) {
    push("robots", 0, [
      { severity: "error", category: "robots", message: "robots.txt could not be fetched; AI crawler access is unknown." },
    ]);
  } else {
    const blocked = botBlocking(input.robotsTxt);
    const blockedBots = TRACKED_BOTS.filter((b) => blocked.get(b));
    const allowed = TRACKED_BOTS.length - blockedBots.length;
    const earned = Math.round((allowed / TRACKED_BOTS.length) * weightOf("robots"));
    push(
      "robots",
      earned,
      blockedBots.map((bot) => ({
        severity: bot === "GPTBot" || bot === "ClaudeBot" ? "error" : "warn",
        category: "robots" as const,
        message: `${bot} is disallowed by robots.txt — ${bot === "GPTBot" ? "ChatGPT training/search crawling" : "this AI crawler"} may not access the site.`,
      })),
    );
  }

  // ── structured data (25) ─────────────────────────────────────────────
  if (!input.homepageHtml) {
    push("structured", 0, [
      { severity: "error", category: "structured", message: "Homepage could not be fetched; structured data unknown." },
    ]);
  } else {
    const types = jsonLdTypes(input.homepageHtml);
    const earned = Math.round((Math.min(types.size, 3) / 3) * weightOf("structured"));
    push(
      "structured",
      earned,
      types.size === 0
        ? [{ severity: "warn", category: "structured", message: "No JSON-LD structured data found on the homepage." }]
        : [
            {
              severity: "info",
              category: "structured",
              message: `Structured data types found: ${[...types].slice(0, 6).join(", ")}.`,
            },
          ],
    );
  }

  // ── llms.txt (15) ────────────────────────────────────────────────────
  const llmsHasLinks = (t: string | null) => !!t && /https?:\/\//.test(t);
  if (llmsHasLinks(input.llmsTxt)) {
    push("llms", weightOf("llms"), []);
  } else if (input.llmsTxt) {
    push("llms", Math.round(weightOf("llms") / 2), [
      { severity: "warn", category: "llms", message: "llms.txt exists but contains no links for AI systems to follow." },
    ]);
  } else if (llmsHasLinks(input.llmsFullTxt)) {
    push("llms", Math.round(weightOf("llms") * 0.66), [
      { severity: "warn", category: "llms", message: "llms-full.txt exists with links, but llms.txt (the index AI systems read first) is missing." },
    ]);
  } else {
    push("llms", 0, [
      { severity: "warn", category: "llms", message: "No llms.txt found — AI systems get no curated entry point to your content." },
    ]);
  }

  // ── meta basics (15: title 4 · description 4 · canonical 3 · og:title 4)
  if (!input.homepageHtml) {
    push("meta", 0, [
      { severity: "error", category: "meta", message: "Homepage unavailable; meta basics unknown." },
    ]);
  } else {
    const html = input.homepageHtml;
    let earned = 0;
    const metaFindings: AiReadinessFinding[] = [];
    const checks: Array<[RegExp, number, string]> = [
      [/<title[^>]*>\s*\S[^<]*<\/title>/i, 4, "Missing page <title>."],
      [/<meta[^>]+name=["']description["'][^>]+content=["'][^"']+["']/i, 4, "Missing meta description."],
      [/<link[^>]+rel=["']canonical["']/i, 3, "Missing canonical link."],
      [/<meta[^>]+property=["']og:title["']/i, 4, "Missing Open Graph title."],
    ];
    for (const [re, points, message] of checks) {
      if (re.test(html)) earned += points;
      else metaFindings.push({ severity: "warn", category: "meta", message });
    }
    push("meta", earned, metaFindings);
  }

  // ── sitemap (5) ──────────────────────────────────────────────────────
  if (!input.sitemapXml) {
    push("sitemap", 0, [
      { severity: "warn", category: "sitemap", message: "Sitemap could not be fetched (expected at /sitemap.xml)." },
    ]);
  } else if (/<(urlset|sitemapindex)[\s>]/i.test(input.sitemapXml) && /<loc>/i.test(input.sitemapXml)) {
    push("sitemap", weightOf("sitemap"), []);
  } else {
    push("sitemap", 2, [
      { severity: "warn", category: "sitemap", message: "Sitemap exists but looks empty or unparseable." },
    ]);
  }

  const score = categories.reduce((sum, c) => sum + c.earned, 0);
  return { domain: input.domain, score, categories, findings, checkedAt };
}

async function fetchBounded(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: { "user-agent": "ALAMINN-AiReadinessAudit/1.0 (+https://alaminn.info)" },
    });
    if (!res.ok) return null;
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > MAX_FETCH_BYTES) return null;
    const text = await res.text();
    return text.slice(0, MAX_FETCH_BYTES);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Fetches the five audit inputs for an already-normalized domain. */
export async function fetchAiReadinessInputs(domain: string): Promise<AiReadinessInput> {
  const base = `https://${domain}`;
  const [robotsTxt, llmsTxt, llmsFullTxt, homepageHtml, sitemapXml] = await Promise.all([
    fetchBounded(`${base}/robots.txt`),
    fetchBounded(`${base}/llms.txt`),
    fetchBounded(`${base}/llms-full.txt`),
    fetchBounded(`${base}/`),
    fetchBounded(`${base}/sitemap.xml`),
  ]);
  return { domain, robotsTxt, llmsTxt, llmsFullTxt, homepageHtml, sitemapXml };
}
