/**
 * The path matcher the browser tests use for canonical and share-card URLs
 * (`tests/support/regex.ts`).
 *
 * A path that contains a pattern character must match itself and nothing
 * else, so that the tests still fail on a URL that is genuinely wrong.
 */
import { describe, expect, it } from "vitest";
import { escapeRegExp, pathPattern } from "../support/regex";

const ORIGIN = "https://alaminn.info";

describe("escapeRegExp", () => {
  it("escapes every character that has a meaning in a pattern", () => {
    for (const character of "\\^$.*+?()[]{}|") {
      expect(escapeRegExp(character), character).toBe(`\\${character}`);
    }
  });

  it("leaves ordinary characters alone", () => {
    expect(escapeRegExp("")).toBe("");
    expect(escapeRegExp("plain-path")).toBe("plain-path");
    expect(escapeRegExp("/higher-study/sop-builder")).toBe(
      "/higher-study/sop-builder",
    );
    expect(escapeRegExp("/content/a/b")).toBe("/content/a/b");
  });

  it("escapes each character once, wherever it is", () => {
    expect(escapeRegExp("a.b*c")).toBe("a\\.b\\*c");
    expect(escapeRegExp("...\\")).toBe("\\.\\.\\.\\\\");
    expect(escapeRegExp("[x](y)")).toBe("\\[x\\]\\(y\\)");
  });
});

describe("pathPattern", () => {
  // [path, addresses that must not match it]
  const cases: [string, string[]][] = [
    ["/", ["https://alaminn.info/about", "https://alaminn.info/feed.xml"]],
    ["/feed.xml", [`${ORIGIN}/feedx.xml`, `${ORIGIN}/feed.xml.bak`]],
    [
      "/content/example",
      [`${ORIGIN}/content/examples`, `${ORIGIN}/content/example/extra`],
    ],
    // "+" used to repeat the "a" before it.
    ["/higher-study/a+b", [`${ORIGIN}/higher-study/aab`, `${ORIGIN}/higher-study/b`]],
    // "(…)" used to make the group optional.
    [
      "/content/a(b)",
      [`${ORIGIN}/content/ab`, `${ORIGIN}/content/a(b`, `${ORIGIN}/content/ab)`],
    ],
    // "." used to stand for any character.
    ["/content/a.b", [`${ORIGIN}/content/axb`, `${ORIGIN}/content/a.b.c`]],
    // "[…]" used as a character class.
    ["/content/a[b]", [`${ORIGIN}/content/ab`, `${ORIGIN}/content/axb`]],
    // "{…}" used as a quantifier.
    ["/content/a{b}", [`${ORIGIN}/content/ab`, `${ORIGIN}/content/a{b`]],
    // "|" used as an alternative.
    ["/content/a|b", [`${ORIGIN}/content/a`, `${ORIGIN}/content/b`]],
    // "*" and "?" used to repeat or drop the character before them.
    ["/content/a*b", [`${ORIGIN}/content/ab`, `${ORIGIN}/content/aaab`]],
    ["/content/a?b", [`${ORIGIN}/content/ab`, `${ORIGIN}/content/b`]],
    // "^" and "$" used as anchors.
    ["/content/a^b", [`${ORIGIN}/content/ab`, `${ORIGIN}/content/a^b/c`]],
    ["/content/a$b", [`${ORIGIN}/content/ab`, `${ORIGIN}/content/a$b/c`]],
    // "\" used to turn "b" into a word boundary.
    [
      "/content/a\\b",
      [`${ORIGIN}/content/ab`, `${ORIGIN}/content/a\\bc`, `${ORIGIN}/content/a/b`],
    ],
  ];

  it.each(cases)("matches %s literally and rejects look-alikes", (path, decoys) => {
    const pattern = pathPattern(path);

    expect(pattern.test(`${ORIGIN}${path}`)).toBe(true);
    for (const decoy of decoys) {
      expect(pattern.test(decoy), decoy).toBe(false);
    }
  });

  it("matches only at the end of the address", () => {
    const pattern = pathPattern("/about");

    expect(pattern.test(`${ORIGIN}/about`)).toBe(true);
    expect(pattern.test(`${ORIGIN}/about-us`)).toBe(false);
    expect(pattern.test(`${ORIGIN}/about/`)).toBe(false);
    expect(pattern.test(`${ORIGIN}/about?ref=1`)).toBe(false);
    expect(pattern.test(`${ORIGIN}/about#top`)).toBe(false);
    expect(pattern.test(`${ORIGIN}/team/about`)).toBe(true);
  });

  it("still fails on a canonical that is wrong", () => {
    const pattern = pathPattern("/case-studies");

    expect(pattern.test(`${ORIGIN}/case-studies`)).toBe(true);
    expect(pattern.test(`${ORIGIN}/projects`)).toBe(false);
    expect(pattern.test(`${ORIGIN}/case-studies/alaminn-info`)).toBe(false);
    expect(pattern.test(`${ORIGIN}/case-studiesx`)).toBe(false);
  });
});
