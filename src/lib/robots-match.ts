/**
 * robots.txt path matching in linear time (RFC 9309 §2.2.2).
 *
 * A rule matches when its pattern matches the beginning of the path; a
 * trailing `$` anchors the end of the path. `*` matches any run of
 * characters, every other character matches itself.
 *
 * Patterns arrive from a remote robots.txt, so they are never compiled into a
 * regular expression. Translating `*` to `.*` backtracks exponentially: the
 * pattern `/a*a*a*a*a*a*a*a*a*a*a*a*b` against `/aaaa…c` keeps a worker busy
 * for minutes, which lets any crawled host stall collection. The matcher
 * below keeps one backtracking point (the most recent `*`) and never revisits
 * an earlier one, so its cost is bounded by path length × pattern length.
 */
export function matchesRobotsPattern(path: string, pattern: string): boolean {
  const endAnchored = pattern.endsWith("$");
  const body = endAnchored ? pattern.slice(0, -1) : pattern;
  let si = 0; // index into the path
  let pi = 0; // index into the pattern body
  let star = -1; // most recent `*` in the pattern body
  let mark = 0; // path index where that `*` started matching

  // Prefix match: the pattern may finish anywhere in the path.
  // End-anchored: every path character must be consumed.
  while (endAnchored ? si < path.length : pi < body.length) {
    if (pi < body.length && body[pi] === "*") {
      star = pi;
      mark = si;
      pi++;
    } else if (pi < body.length && si < path.length && body[pi] === path[si]) {
      si++;
      pi++;
    } else if (star !== -1 && mark < path.length) {
      // Let the most recent `*` absorb one more character and retry.
      pi = star + 1;
      mark++;
      si = mark;
    } else {
      return false;
    }
  }

  if (!endAnchored) return true;
  while (pi < body.length && body[pi] === "*") pi++;
  return pi === body.length;
}
