/**
 * robots.txt awareness for the intelligence collector (module spec §2, §5:
 * collect only information that is publicly accessible AND permitted by
 * each source's terms; never bypass robots.txt or access restrictions).
 *
 * Implements the subset of the robots exclusion protocol needed for
 * gate-keeping a fetch: User-agent groups, Disallow, Allow (longest-match
 * wins), and Crawl-delay. When robots.txt cannot be fetched, the caller
 * treats the source as UNKNOWN and skips the fetch (conservative default).
 */

import { fetchApprovedSource } from "@/lib/uci/source-fetch";

const USER_AGENT = "ALO-Education-Intelligence/1.0 (+https://alaminn.info; contact: hello@alaminn.info)";
export const INTELLIGENCE_USER_AGENT = USER_AGENT;

export interface RobotsDecision {
  allowed: boolean;
  /** known = robots.txt consulted; unknown = robots unreachable → conservative skip */
  certainty: "known" | "unknown";
  crawlDelayMs: number;
  robotsUrl: string;
}

interface RobotsRule {
  path: string;
  allow: boolean;
}

const MAX_ROBOTS_BYTES = 256 * 1024;
const ROBOTS_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6h

/**
 * Bounded cache: entries expire after the TTL and the oldest origins are
 * evicted once the cap is reached, so a long-running collector that visits
 * many hosts cannot grow this map without limit.
 */
const MAX_CACHE_ENTRIES = 500;
const cache = new Map<string, { at: number; rules: RobotsRule[] | null; delayMs: number }>();

const AGENT_TOKEN = "alo-education-intelligence";

export function parseRobots(text: string): { rules: RobotsRule[]; delayMs: number } {
  // Consecutive User-agent lines share a group. Any directive starts the
  // rule section (including empty Allow/Disallow and extensions), so a later
  // User-agent starts a new group rather than inheriting prior directives.
  interface Group {
    agents: string[];
    rules: RobotsRule[];
    delayMs: number;
  }
  const groups: Group[] = [];
  let current: Group | null = null;
  let currentHasDirectives = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === "user-agent") {
      if (!current || currentHasDirectives) {
        current = { agents: [], rules: [], delayMs: 0 };
        groups.push(current);
        currentHasDirectives = false;
      }
      current.agents.push(value.toLowerCase());
      continue;
    }
    if (!current) {
      // Directives before the first User-agent line apply to nobody.
      continue;
    }
    currentHasDirectives = true;
    if (field === "crawl-delay") {
      const seconds = Number.parseFloat(value);
      if (Number.isFinite(seconds) && seconds >= 0) current.delayMs = Math.min(seconds, 60) * 1000;
      continue;
    }
    if (field === "disallow" || field === "allow") {
      if (value) current.rules.push({ path: value, allow: field === "allow" });
    }
  }

  // Duplicate matching agent groups are combined; an explicit group takes
  // precedence over `*`, which is a fallback rather than an addition.
  const exactGroups = groups.filter((group) => group.agents.includes(AGENT_TOKEN));
  const selected = exactGroups.length
    ? exactGroups
    : groups.filter((group) => group.agents.includes("*"));
  return {
    rules: selected.flatMap((group) => group.rules),
    // Crawl-delay is an extension; use the largest matching value to stay
    // conservative when groups specify different delays.
    delayMs: selected.reduce((delay, group) => Math.max(delay, group.delayMs), 0),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function robotsRuleMatchLength(pattern: string): number {
  const pathPattern = pattern.endsWith("$") ? pattern.slice(0, -1) : pattern;
  // RFC 9309 measures specificity in octets; `*` and terminal `$` are
  // operators and do not add specificity.
  return new TextEncoder().encode(pathPattern.replaceAll("*", "")).length;
}

function matchesRobotsRule(path: string, pattern: string): boolean {
  const endAnchored = pattern.endsWith("$");
  const body = endAnchored ? pattern.slice(0, -1) : pattern;
  const regex = new RegExp(`^${body.split("*").map(escapeRegExp).join(".*")}${endAnchored ? "$" : ""}`);
  return regex.test(path);
}

/** Longest-specific-match decision, per the robots exclusion protocol. */
export function decideByRules(
  path: string,
  rules: readonly RobotsRule[]
): { allowed: boolean; matched: boolean } {
  let best: RobotsRule | null = null;
  let bestLength = -1;
  for (const rule of rules) {
    if (!matchesRobotsRule(path, rule.path)) continue;
    const matchLength = robotsRuleMatchLength(rule.path);
    if (matchLength > bestLength || (matchLength === bestLength && rule.allow && !best?.allow)) {
      best = rule;
      bestLength = matchLength;
    }
  }
  if (!best) return { allowed: true, matched: false }; // no matching rule → allowed
  return { allowed: best.allow, matched: true };
}

async function fetchPublicRobots(url: string): Promise<Response> {
  const target = new URL(url);
  const source = new URL(target.origin);
  const response = await fetchApprovedSource(target, source, {
    userAgent: USER_AGENT,
    maxBytes: MAX_ROBOTS_BYTES,
    timeout: 10_000,
  });
  const body = [204, 205, 304].includes(response.status)
    ? null
    : Uint8Array.from(response.body);
  return new Response(body, { status: response.status });
}

export async function fetchRobots(
  origin: string,
  fetchImpl?: typeof fetch
): Promise<{ rules: RobotsRule[] | null; delayMs: number }> {
  const cached = cache.get(origin);
  if (cached && Date.now() - cached.at < ROBOTS_CACHE_TTL_MS) {
    return { rules: cached.rules, delayMs: cached.delayMs };
  }
  const robotsUrl = new URL("/robots.txt", origin).toString();
  let rules: RobotsRule[] | null = null;
  let delayMs = 0;
  try {
    const res = fetchImpl
      ? await fetchImpl(robotsUrl, {
          headers: { "user-agent": USER_AGENT },
          signal: AbortSignal.timeout(10_000),
          redirect: "follow",
        })
      : await fetchPublicRobots(robotsUrl);
    if (res.ok) {
      const text = (await res.text()).slice(0, MAX_ROBOTS_BYTES);
      const parsed = parseRobots(text);
      rules = parsed.rules;
      delayMs = parsed.delayMs;
    } else if (res.status === 404 || res.status === 410) {
      rules = []; // no robots.txt → crawling permitted, still politely
    }
    // other statuses (5xx, 403): unknown → keep rules null (conservative)
  } catch {
    rules = null; // unreachable → unknown
  }
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [key, entry] of cache) {
      if (now - entry.at >= ROBOTS_CACHE_TTL_MS) cache.delete(key);
    }
    while (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next();
      if (oldest.done) break;
      cache.delete(oldest.value);
    }
  }
  cache.set(origin, { at: Date.now(), rules, delayMs });
  return { rules, delayMs };
}

/**
 * Decide whether the collector may fetch a URL. Never bypasses a
 * restriction: explicit deny, or an unreachable robots.txt, both result in
 * allowed=false (the job is recorded as skipped-permissions).
 */
export async function canFetch(
  url: string,
  fetchImpl?: typeof fetch
): Promise<RobotsDecision> {
  let origin: string;
  let path: string;
  try {
    const parsed = new URL(url);
    origin = parsed.origin;
    path = parsed.pathname + (parsed.search || "");
  } catch {
    return { allowed: false, certainty: "unknown", crawlDelayMs: 0, robotsUrl: "" };
  }
  const robotsUrl = new URL("/robots.txt", origin).toString();
  const { rules, delayMs } = await fetchRobots(origin, fetchImpl);
  if (rules === null) {
    return { allowed: false, certainty: "unknown", crawlDelayMs: delayMs, robotsUrl };
  }
  const { allowed } = decideByRules(path, rules);
  return { allowed, certainty: "known", crawlDelayMs: delayMs, robotsUrl };
}

/** Test hook: clear the robots cache. */
export function clearRobotsCache(): void {
  cache.clear();
}
