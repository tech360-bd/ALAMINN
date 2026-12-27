#!/usr/bin/env node
/**
 * Builds docs/integrations/repo-catalog.json from GitHub metadata.
 * Uses the authenticated `gh` CLI (no token is read or written by this script).
 *
 * Usage: node scripts/repo-catalog/fetch.mjs [--since=YYYY-MM-DD]
 *
 * Every repository returned for a listed owner is kept. Nothing is dropped
 * by license or category. Disposition (reuse / isolated service / native /
 * future / exclude) is a separate field and is set in dispositions.json.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const sinceArg = process.argv.find((a) => a.startsWith("--since="))?.split("=")[1];
const since = sinceArg ?? new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString().slice(0, 10);

const OWNERS = [
  { login: "Prince-Mendiratta", kind: "users", source: "https://github.com/Prince-Mendiratta/BotsApp.git" },
  { login: "OpenIPC", kind: "orgs", source: "https://github.com/orgs/OpenIPC/repositories" },
  { login: "wb14123", kind: "users", source: "https://github.com/wb14123?tab=repositories" },
  { login: "lipis", kind: "users", source: "https://github.com/lipis?tab=repositories" },
  { login: "MiniMax-AI", kind: "orgs", source: "https://github.com/orgs/MiniMax-AI/repositories" },
  { login: "Anil-matcha", kind: "users", source: "https://github.com/Anil-matcha?tab=repositories" },
  { login: "EricTechPro", kind: "users", source: "https://github.com/EricTechPro?tab=repositories" },
  { login: "elie222", kind: "users", source: "https://github.com/elie222?tab=repositories" },
];

function gh(args) {
  return execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}

function ghPaginated(path) {
  const out = [];
  for (let page = 1; page < 50; page++) {
    const sep = path.includes("?") ? "&" : "?";
    const items = JSON.parse(gh([`${path}${sep}per_page=100&page=${page}`]));
    const list = Array.isArray(items) ? items : items.items ?? [];
    out.push(...list);
    if (list.length < 100) break;
  }
  return out;
}

function slim(r, origin) {
  return {
    fullName: r.full_name,
    url: r.html_url,
    description: r.description ?? "",
    language: r.language ?? "",
    license: r.license?.spdx_id ?? "NOASSERTION",
    stars: r.stargazers_count ?? 0,
    forks: r.forks_count ?? 0,
    archived: Boolean(r.archived),
    fork: Boolean(r.fork),
    createdAt: r.created_at,
    pushedAt: r.pushed_at,
    topics: r.topics ?? [],
    origin,
  };
}

const repos = new Map();
const ownerStatus = [];

for (const o of OWNERS) {
  const path = o.kind === "orgs" ? `orgs/${o.login}/repos` : `users/${o.login}/repos`;
  try {
    const list = ghPaginated(`${path}?type=owner&sort=pushed`);
    ownerStatus.push({ owner: o.login, source: o.source, count: list.length, ok: true });
    for (const r of list) repos.set(r.full_name, slim(r, `owner:${o.login}`));
  } catch (err) {
    ownerStatus.push({ owner: o.login, source: o.source, count: 0, ok: false, error: String(err.message).split("\n")[0].slice(0, 200) });
  }
}

// Top open-source repositories created in the last ~3 months, ranked by stars.
const q = encodeURIComponent(`created:>=${since} stars:>=50 archived:false fork:false`);
let topCount = 0;
for (let page = 1; page <= 5; page++) {
  const res = JSON.parse(gh([`search/repositories?q=${q}&sort=stars&order=desc&per_page=100&page=${page}`]));
  const items = res.items ?? [];
  for (const r of items) {
    if (!repos.has(r.full_name)) repos.set(r.full_name, slim(r, `top-3-months:${since}`));
    topCount++;
  }
  if (items.length < 100) break;
}

// Keyword categories. First matching rule wins. Repositories matching none are "other".
const CATEGORY_RULES = [
  ["llm-gateway-routing", /\b(gateway|router|routing|openai-compatible|litellm|one-api|new-api|proxy)\b|llm.*(proxy|router)/],
  ["coding-agent", /\b(coding|code[- ]?agent|codex|claude[- ]?code|cursor|aider|swe[- ]?agent|devin|software[- ]engineer|dev[- ]?agent)\b/],
  ["ai-agent-framework", /\b(agent|agents|multi[- ]?agent|orchestrat|workflow|langgraph|crewai|autogen|mcp)\b/],
  ["llm-chat-ui", /\b(chat ?ui|chatbot|librechat|open-?webui|assistant|chat interface)\b/],
  ["voice-speech", /\b(voice|speech|tts|stt|whisper|asr|audio|transcri|speak)\b/],
  ["email", /\b(email|e-?mail|inbox|gmail|smtp|imap|mail)\b/],
  ["sms-messaging", /\b(sms|whatsapp|telegram|twilio|messaging|chat bot)\b/],
  ["browser-automation", /\b(browser|playwright|puppeteer|selenium|scrap|crawl)\b/],
  ["video-media", /\b(video|shorts|ffmpeg|image|photo|avatar|lip[- ]?sync|animation|3d)\b/],
  ["crm-business", /\b(crm|sales|lead|marketing|social media|postiz|campaign|customer)\b/],
  ["search-retrieval", /\b(rag|retrieval|vector|embedding|search engine|knowledge base|memory)\b/],
  ["llm-models-inference", /\b(llm|inference|model|fine-?tun|transformer|gguf|llama|qwen|minimax|diffusion)\b/],
  ["devtools-api", /\b(sdk|api|cli|library|framework|boilerplate|template|starter|tool)\b/],
];

function classify(r) {
  const hay = `${r.fullName} ${r.description} ${r.topics.join(" ")}`.toLowerCase();
  for (const [cat, re] of CATEGORY_RULES) if (re.test(hay)) return cat;
  return "other";
}

// Extra GitHub search pages named by the owner. Each entry is one page of
// results, using the same 10-per-page layout as github.com/search.
const EXTRA_SEARCH_PAGES = [
  { label: "search:personal-app-p5", query: "personal app", page: 5, perPage: 10 },
];
for (const sp of EXTRA_SEARCH_PAGES) {
  const q = encodeURIComponent(sp.query);
  const res = JSON.parse(gh([`search/repositories?q=${q}&sort=best-match&per_page=${sp.perPage}&page=${sp.page}`]));
  for (const r of res.items ?? []) {
    if (!repos.has(r.full_name)) repos.set(r.full_name, slim(r, sp.label));
  }
}

const dispositions = JSON.parse(readFileSync(resolve(here, "dispositions.json"), "utf8"));
const list = [...repos.values()].map((r) => {
  const d = dispositions.byRepo[r.fullName] ?? dispositions.byOwner[r.fullName.split("/")[0]] ?? null;
  return { ...r, disposition: d?.disposition ?? "unassessed", category: d?.category ?? classify(r), notes: d?.notes ?? "" };
});
list.sort((a, b) => a.fullName.localeCompare(b.fullName));

const out = {
  generatedAt: new Date().toISOString(),
  topListSince: since,
  topListCriteria: "created on/after topListSince, stars >= 50, not archived, not a fork; sorted by stars",
  owners: ownerStatus,
  totals: { repositories: list.length, fromOwners: list.filter((r) => r.origin.startsWith("owner:")).length, fromTopList: topCount },
  repositories: list,
};

const dest = resolve(root, "docs/integrations/repo-catalog.json");
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, JSON.stringify(out, null, 2) + "\n");
const byCat = {};
for (const r of list) byCat[r.category] = (byCat[r.category] ?? 0) + 1;
const byLic = {};
for (const r of list) byLic[r.license] = (byLic[r.license] ?? 0) + 1;
console.log(JSON.stringify({ owners: ownerStatus, totals: out.totals, byCategory: byCat, byLicense: byLic }, null, 2));

// Human-readable summary, generated from the JSON above.
const md = [];
md.push("# Repository catalog", "");
md.push("Generated by `scripts/repo-catalog/fetch.mjs` from GitHub metadata. Do not edit by hand; edit `dispositions.json` and re-run.", "");
md.push(`Generated: ${out.generatedAt}. Top-list window: created on/after ${since}.`, "");
md.push("## Totals", "", `- Unique repositories: **${out.totals.repositories}**`, `- From listed owners: ${out.totals.fromOwners}`, `- From top-ranked list (stars, last ~3 months): ${out.totals.fromTopList} returned, deduplicated into the total`, "");
md.push("## Listed owners", "", "| Owner | Source link | Repos fetched | Status |", "|---|---|---|---|");
for (const o of ownerStatus) md.push(`| ${o.owner} | ${o.source} | ${o.count} | ${o.ok ? "ok" : "error: " + (o.error ?? "")} |`);
md.push("", "## Categories", "", "| Category | Count |", "|---|---|");
for (const [k, v] of Object.entries(byCat).sort((a, b) => b[1] - a[1])) md.push(`| ${k} | ${v} |`);
md.push("", "## Licenses", "", "`NOASSERTION` means GitHub did not detect a license. It does not mean the repository is unlicensed. Check the repository before any reuse.", "", "| License | Count |", "|---|---|");
for (const [k, v] of Object.entries(byLic).sort((a, b) => b[1] - a[1])) md.push(`| ${k} | ${v} |`);
md.push("", "## Top ranked open-source repositories (last ~3 months), top 50 by stars", "", "| Repository | Stars | License | Category | Disposition |", "|---|---|---|---|---|");
for (const r of list.filter((x) => x.origin.startsWith("top-3-months")).sort((a, b) => b.stars - a.stars).slice(0, 50))
  md.push(`| [${r.fullName}](${r.url}) | ${r.stars} | ${r.license} | ${r.category} | ${r.disposition} |`);
md.push("", "Full list: `docs/integrations/repo-catalog.json`. Dispositions are `unassessed` until a source review sets them to reuse, isolated service, native alternative, future, or exclude. Excluding a repository from integration does not remove it from this catalog.", "");
writeFileSync(resolve(root, "docs/integrations/REPO-CATALOG.md"), md.join("\n"));
