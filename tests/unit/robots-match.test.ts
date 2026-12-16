import { describe, expect, it } from "vitest";

import { matchesRobotsPattern } from "@/lib/robots-match";
import { robotsAllowsPath } from "@/lib/uci/robots-gate";

/**
 * The reference is the regex the collector used before: `*` → `.*`, everything
 * else escaped, `^` prefix and optional `$` end anchor. It is only used on
 * short inputs here; the matcher must agree with it everywhere.
 */
function referenceMatch(path: string, pattern: string): boolean {
  const endAnchored = pattern.endsWith("$");
  const body = endAnchored ? pattern.slice(0, -1) : pattern;
  const escaped = body.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(`^${escaped}${endAnchored ? "$" : ""}`).test(path);
}

const PATTERNS = [
  "", "/", "$", "*", "/*", "/*$", "/**", "/a", "/a$", "/a*$", "/a/", "/a*b", "/a*b$", "/a*b*c$",
  "/private", "/private/", "/private/*/preview$", "/assets/v1.0$", "/same", "/x?y", "/[a]", "/(a)",
  "/a+b", "/\\d", "/ ", "/a$b", "/%20", "/ü", "/a**b", "/a/*/b/*/c$", "/?", "/#", "/a.b",
];

const PATHS = [
  "", "/", "/a", "/a/", "/ab", "/a/b", "/a/b/c", "/a/b/c/d", "/private", "/private/", "/private/x",
  "/private/x/preview", "/private/x/preview/y", "/assets/v1.0", "/assets/v1.0/x", "/assets/v1x0",
  "/same", "/x?y", "/[a]", "/(a)", "/a+b", "/\\d", "/ ", "/a$b", "/aXb", "/aXbYc", "/%20", "/ü",
  "/üx", "/a*b", "/a*b*c", "/a.b", "/?", "/#", "/x/y/z",
];

describe("robots.txt path matching", () => {
  it("agrees with the regex reference on every pattern and path", () => {
    for (const pattern of PATTERNS) {
      for (const path of PATHS) {
        expect(
          matchesRobotsPattern(path, pattern),
          `pattern ${JSON.stringify(pattern)} path ${JSON.stringify(path)}`,
        ).toBe(referenceMatch(path, pattern));
      }
    }
  });

  it("treats every non-wildcard character literally, including `*` in the path", () => {
    expect(matchesRobotsPattern("/a*b", "/a*b$")).toBe(true);
    expect(matchesRobotsPattern("/a*b", "/a*b")).toBe(true);
    expect(matchesRobotsPattern("/x/a*b", "/a*b")).toBe(false);
    expect(matchesRobotsPattern("/a.c", "/a.c$")).toBe(true);
    expect(matchesRobotsPattern("/abc", "/a.c$")).toBe(false);
    expect(matchesRobotsPattern("/a(b)", "/a(b)$")).toBe(true);
  });

  it("evaluates a hostile wildcard pattern in linear time", () => {
    // `.*` repeated: the regex form needs 5,000^60 steps for this input.
    const pattern = "/" + "a*".repeat(60) + "b";
    const path = "/" + "a".repeat(5_000) + "c";

    const started = performance.now();
    expect(matchesRobotsPattern(path, pattern)).toBe(false);
    expect(performance.now() - started).toBeLessThan(1_000);

    expect(matchesRobotsPattern("/" + "a".repeat(5_000) + "b", pattern)).toBe(true);
  });

  it("evaluates a long near-match after a wildcard without backtracking blow-up", () => {
    const pattern = "/*" + "a".repeat(2_000) + "b";
    const path = "/" + "a".repeat(4_000) + "c";

    const started = performance.now();
    expect(matchesRobotsPattern(path, pattern)).toBe(false);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe("UCI robots gate", () => {
  it("combines the bot's groups, falls back to `*`, and prefers the longest rule", () => {
    const robots = [
      "User-agent: *",
      "Disallow: /",
      "User-agent: ALOEduIntelBot",
      "Disallow: /private/",
      "Allow: /private/public/",
      "Disallow: /assets/*.pdf$",
      "Allow: /assets/report.pdf",
    ].join("\n");

    expect(robotsAllowsPath(robots, "/courses/msc")).toBe(true);
    expect(robotsAllowsPath(robots, "/private/secret")).toBe(false);
    expect(robotsAllowsPath(robots, "/private/public/page")).toBe(true);
    expect(robotsAllowsPath(robots, "/assets/guide.pdf")).toBe(false);
    expect(robotsAllowsPath(robots, "/assets/guide.pdf?download=1")).toBe(true);
    expect(robotsAllowsPath(robots, "/assets/report.pdf")).toBe(true);
    expect(robotsAllowsPath("User-agent: *\nDisallow: /admin/\n", "/admin/tool")).toBe(false);
    expect(robotsAllowsPath("", "/anything")).toBe(true);
  });

  it("ignores comments, blank lines and rules before the first group", () => {
    const robots = [
      "# comment",
      "Disallow: /orphan/",
      "",
      "User-agent: ALOEduIntelBot # inline comment",
      "Disallow: /blocked/",
    ].join("\n");

    expect(robotsAllowsPath(robots, "/orphan/x")).toBe(true);
    expect(robotsAllowsPath(robots, "/blocked/x")).toBe(false);
  });

  it("evaluates a hostile wildcard rule in linear time", () => {
    const robots = `User-agent: ALOEduIntelBot\nDisallow: /${"a*".repeat(60)}b\n`;
    const path = "/" + "a".repeat(5_000) + "c";

    const started = performance.now();
    expect(robotsAllowsPath(robots, path)).toBe(true);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
