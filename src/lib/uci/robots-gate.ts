import { matchesRobotsPattern } from "@/lib/robots-match";

/** Product token of the UCI verification bot (the `User-agent` we send). */
export const UCI_ROBOTS_AGENT_TOKEN = "aloeduintelbot";

/**
 * Decide whether the UCI verification bot may fetch `path` under `robotsTxt`.
 *
 * Every group naming the bot is combined; `*` groups are used only when no
 * group names the bot. The longest matching rule wins and Allow wins a tie.
 * Rule matching is delegated to the shared linear-time matcher, so a hostile
 * robots.txt cannot stall the job.
 */
export function robotsAllowsPath(robotsTxt: string, path: string): boolean {
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let current: { agents: string[]; allow: string[]; disallow: string[] } | null = null;
  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const [k, ...rest] = line.split(":");
    const key = k.trim().toLowerCase();
    const val = rest.join(":").trim();
    if (key === "user-agent") {
      if (!current || current.allow.length || current.disallow.length) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(val.toLowerCase());
    } else if (current && (key === "allow" || key === "disallow")) {
      if (val) current[key].push(val);
    }
  }
  const specific = groups.filter((g) => g.agents.includes(UCI_ROBOTS_AGENT_TOKEN));
  const matches = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
  const group = { allow: matches.flatMap((g) => g.allow), disallow: matches.flatMap((g) => g.disallow) };
  const pathRules: { len: number; allow: boolean }[] = [];
  for (const allow of group.allow) {
    if (matchesRobotsPattern(path, allow)) pathRules.push({ len: Buffer.byteLength(allow), allow: true });
  }
  for (const disallow of group.disallow) {
    if (matchesRobotsPattern(path, disallow)) pathRules.push({ len: Buffer.byteLength(disallow), allow: false });
  }
  if (!pathRules.length) return true;
  pathRules.sort((x, y) => (y.len - x.len) || Number(y.allow) - Number(x.allow));
  return pathRules[0].allow;
}
