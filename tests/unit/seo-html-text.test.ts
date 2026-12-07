/**
 * Visible-text extraction for the keyword check (`src/lib/seo/html-text.ts`).
 *
 *   - Entities are decoded once, so encoded markup never becomes markup.
 *   - Script, style, noscript and title content is never visible text,
 *     whatever the closing tag looks like and however the element is broken.
 *   - Tags, comments and attribute values are read the way a browser reads
 *     them, and ordinary text that only looks like markup is kept.
 */
import { describe, expect, it } from "vitest";
import {
  decodeEntities,
  elementTexts,
  titleText,
  visibleText,
} from "@/lib/seo/html-text";
import { checkKeyword } from "@/lib/seo/keyword-check";
import { auditHtml } from "@/lib/kits/seo";

describe("decodeEntities", () => {
  it("decodes the entities a page is written with", () => {
    expect(decodeEntities("Tom &amp; Jerry")).toBe("Tom & Jerry");
    expect(decodeEntities("&lt;b&gt;")).toBe("<b>");
    expect(decodeEntities("&quot;quoted&quot;")).toBe('"quoted"');
    expect(decodeEntities("it&apos;s &#39;s")).toBe("it's 's");
    expect(decodeEntities("a&nbsp;b")).toBe("a b");
    expect(decodeEntities("&AMP; &Lt; &#X41;")).toBe("& < A");
  });

  it("decodes numeric and hexadecimal Unicode entities", () => {
    expect(decodeEntities("dash &#8212; here")).toBe("dash — here");
    expect(decodeEntities("dash &#x2014; here")).toBe("dash — here");
    expect(decodeEntities("&#x1F600;")).toBe("\u{1F600}");
    expect(decodeEntities("&#128512;")).toBe("\u{1F600}");
  });

  it("decodes once: an escaped entity stays an entity", () => {
    expect(decodeEntities("&amp;lt;script&amp;gt;")).toBe("&lt;script&gt;");
    expect(decodeEntities("&amp;amp;")).toBe("&amp;");
    expect(decodeEntities("&amp;#39;")).toBe("&#39;");
    // Encoded markup becomes the text "<script>", never a tag.
    expect(decodeEntities("&lt;script&gt;alert(1)&lt;/script&gt;")).toBe(
      "<script>alert(1)</script>",
    );
  });

  it("leaves malformed and unsupported entities as written", () => {
    for (const input of [
      "&amp",
      "&;",
      "&#;",
      "&#x;",
      "&#xZZ;",
      "&unknown;",
      "&amp ;",
      "&# 39;",
    ]) {
      expect(decodeEntities(input), input).toBe(input);
    }
    // An ampersand that starts nothing is literal; the entity after it is
    // still one entity, which is what a browser shows.
    expect(decodeEntities("&&amp;")).toBe("&&");
  });

  it("leaves a number that is not a Unicode scalar value as written", () => {
    for (const input of ["&#0;", "&#999999999;", "&#x110000;", "&#xD800;", "&#55357;"]) {
      expect(decodeEntities(input), input).toBe(input);
    }
  });

  it("returns plain text without an entity", () => {
    expect(decodeEntities("no entities here")).toBe("no entities here");
    expect(decodeEntities("")).toBe("");
  });
});

describe("visibleText", () => {
  it("keeps the text and drops the tags", () => {
    expect(visibleText("<p>Hello</p><p>world</p>")).toBe("Hello world");
    expect(visibleText("<ul><li>one</li><li>two</li></ul>")).toBe("one two");
    expect(visibleText("plain text")).toBe("plain text");
    expect(visibleText("")).toBe("");
  });

  it("drops comments, doctypes and processing instructions", () => {
    expect(visibleText("<!-- hidden -->visible")).toBe("visible");
    expect(visibleText("<!-- a > b -->visible")).toBe("visible");
    expect(visibleText("<!-->visible")).toBe("visible");
    expect(visibleText("<!--->visible")).toBe("visible");
    expect(visibleText("a<!-- never closed")).toBe("a");
    expect(visibleText("<!doctype html><html><body>hi</body></html>")).toBe("hi");
    expect(visibleText("<?xml version='1.0'?><p>hi</p>")).toBe("hi");
  });

  it("never shows script content, whatever the closing tag looks like", () => {
    expect(visibleText("<p>a</p><script>alert(1)</script><p>b</p>")).toBe("a b");
    expect(visibleText("<p>a</p><script>alert(1)</script ><p>b</p>")).toBe("a b");
    expect(visibleText("<p>a</p><script>alert(1)</script\n><p>b</p>")).toBe("a b");
    expect(visibleText("<p>a</p><script>alert(1)</SCRIPT><p>b</p>")).toBe("a b");
    expect(visibleText("<p>a</p><SCRIPT>alert(1)</SCRIPT><p>b</p>")).toBe("a b");
    expect(visibleText("<p>a</p><script>alert(1)</script foo='>'>b")).toBe("a b");
    expect(visibleText("<p>a</p><script>alert(1)</script/>b")).toBe("a b");
  });

  it("handles script attributes, multiline content and a closing tag inside a string", () => {
    expect(
      visibleText('<script type="text/javascript" src="/x.js" defer></script>text'),
    ).toBe("text");
    expect(visibleText('<script data-x="a>b">alert(1)</script>text')).toBe("text");
    expect(visibleText("<script>\nvar x = 1;\nalert(x);\n</script>text")).toBe("text");
    // A browser ends the script at the first closing tag, string or not, so
    // the rest of the string is visible text.
    expect(visibleText('<script>var s = "</script>";</script>after')).toBe(
      '"; after',
    );
  });

  it("treats an unclosed script as script to the end of the document", () => {
    expect(visibleText("<p>a</p><script>alert(1)")).toBe("a");
    expect(visibleText("<p>a</p><script src='/x.js'>")).toBe("a");
    expect(visibleText("<p>a</p><script>alert(1)</script")).toBe("a");
  });

  it("does not treat a similarly named element as a script", () => {
    expect(visibleText("<scriptx>visible</scriptx>")).toBe("visible");
    expect(visibleText("<p>Use the script tag and the style attribute.</p>")).toBe(
      "Use the script tag and the style attribute.",
    );
    expect(visibleText("<p>JavaScript and stylesheets are not markup.</p>")).toBe(
      "JavaScript and stylesheets are not markup.",
    );
  });

  it("hides style and noscript content and keeps textarea content as text", () => {
    expect(visibleText("<style>.a { color: red }</style >text")).toBe("text");
    expect(visibleText("<noscript><p>fallback</p></noscript>text")).toBe("text");
    expect(visibleText("<textarea><b>x</b></textarea>")).toBe("<b>x</b>");
  });

  it("reads a tag that contains a quoted angle bracket as one tag", () => {
    expect(visibleText('<a title="a > b" href="/x">link</a>')).toBe("link");
    expect(visibleText("<a title='it\"s > fine'>x</a>")).toBe("x");
    expect(visibleText('<p data-x = "1 > 2">y</p>')).toBe("y");
  });

  it("keeps ordinary text that only looks like markup", () => {
    expect(visibleText("<p>2 < 3 and 4 > 3</p>")).toBe("2 < 3 and 4 > 3");
    expect(visibleText("<p>Costs <£100</p>")).toBe("Costs <£100");
    expect(visibleText("<p>3 < 4</p>")).toBe("3 < 4");
    expect(visibleText("<p>a &lt; b</p>")).toBe("a < b");
  });

  it("shows an unfinished tag as the text a browser would show", () => {
    expect(visibleText("<p>text</p><b")).toBe("text <b");
    expect(visibleText("<p>a</p><script src='/x.js'")).toBe("a <script src='/x.js'");
    expect(visibleText('<p>ok</p><a title="abc')).toBe('ok <a title="abc');
  });

  it("decodes entities in the text exactly once", () => {
    expect(visibleText("<p>Tom &amp; Jerry</p>")).toBe("Tom & Jerry");
    expect(visibleText("<p>&amp;lt;script&amp;gt;</p>")).toBe("&lt;script&gt;");
    expect(visibleText("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>")).toBe(
      "<script>alert(1)</script>",
    );
  });
});

describe("titleText", () => {
  it("reads the first title element", () => {
    expect(titleText("<html><head><title>Higher study</title></head></html>")).toBe(
      "Higher study",
    );
    expect(titleText("<title >a &amp; b</title >")).toBe("a & b");
    expect(titleText("<title>first</title><title>second</title>")).toBe("first");
  });

  it("keeps raw text and markup-looking text inside the title", () => {
    expect(titleText("<title>a < b</title>")).toBe("a < b");
    expect(titleText("<title>Guide</title >")).toBe("Guide");
  });

  it("is empty without a title and reads to the end when it is never closed", () => {
    expect(titleText("<html><body><p>no title</p></body></html>")).toBe("");
    expect(titleText("<title>never closed")).toBe("never closed");
  });
});

describe("elementTexts", () => {
  it("reads every heading in document order, without its inner tags", () => {
    const html =
      "<h1>Higher <span>Study</span> in the UK</h1><h2>Steps</h2><h3>Timeline</h3><p>Body</p>";
    expect(elementTexts(html, ["h1"])).toEqual(["Higher Study in the UK"]);
    expect(elementTexts(html, ["h2", "h3"])).toEqual(["Steps", "Timeline"]);
  });

  it("accepts attributes and whitespace in the tags", () => {
    expect(elementTexts('<h1 class="a > b" id="x">Title</h1 >', ["h1"])).toEqual([
      "Title",
    ]);
    expect(elementTexts("<H1>Title</H1>", ["h1"])).toEqual(["Title"]);
  });

  it("closes a heading when the next one starts and at the end of the input", () => {
    expect(elementTexts("<h1>one<h1>two</h1>", ["h1"])).toEqual(["one", "two"]);
    expect(elementTexts("<h2>unclosed", ["h2"])).toEqual(["unclosed"]);
    expect(elementTexts("<p>no heading</p>", ["h1"])).toEqual([]);
  });

  it("ignores hidden content and a closing tag that does not match", () => {
    expect(elementTexts("<h1>a<script>x</script>b</h1>", ["h1"])).toEqual(["a b"]);
    expect(elementTexts("<h1>a</h2>b</h1>", ["h1"])).toEqual(["a b"]);
  });
});

describe("checkKeyword with the extraction", () => {
  const phrase = "higher study";
  const page = (body: string, head = "") =>
    `<!doctype html><html><head><title>About</title><meta name="description" content="About us">${head}</head><body><h1>About</h1>${body}</body></html>`;

  it("does not count the phrase inside a script, however the script is written", () => {
    for (const script of [
      "<script>var higher study = 'higher study';</script>",
      "<script>var higher study = 'higher study';</script >",
      "<SCRIPT>var higher study = 'higher study';</SCRIPT>",
      "<script type='module'>\nconst higher study = 1;\n</script>",
      '<script data-note="a>b">const higher study = 1;</script>',
      "<script>const higher study = 1;",
    ]) {
      const result = checkKeyword(page(`<p>Our team.</p>${script}`), "/about", phrase);
      expect(result.occurrences, script).toBe(0);
      expect(result.wordCount, script).toBe(3);
    }
  });

  it("reads a title whose closing tag has whitespace", () => {
    const result = checkKeyword(
      "<html><head><title >Higher study guide</title ></head><body><h1>About</h1></body></html>",
      "/about",
      phrase,
    );
    expect(result.checks.find((c) => c.id === "keyword-title")?.status).toBe("pass");
  });

  it("returns encoded markup as the plain text it is", () => {
    const result = checkKeyword(
      page("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>"),
      "/about",
      phrase,
    );
    // The words a reader sees are counted ("About" from the H1, then
    // script, alert, 1, script); nothing is parsed as markup.
    expect(result.wordCount).toBe(5);
    expect(result.checks.find((c) => c.id === "keyword-h1")?.detail).toBe("H1: About");
  });

  it("does not throw on an entity that is not a Unicode scalar value", () => {
    expect(() =>
      checkKeyword(page("<p>a &#999999999; b &#xD800; c</p>"), "/about", "a"),
    ).not.toThrow();
  });
});

describe("auditHtml (cross-cutting: src/lib/kits/seo.ts)", () => {
  const url = "https://alaminn.info/page";
  const page = (head: string) =>
    `<!doctype html><html><head>${head}</head><body><h1>Page</h1></body></html>`;

  it("decodes the title once, so encoded markup stays text", () => {
    // Single decoding: "Guide &lt;script&gt;" is 20 characters and passes.
    // A second pass would turn it into "Guide <script>" (14) and fail.
    const result = auditHtml(page("<title>Guide &amp;lt;script&amp;gt;</title>"), url, 120);
    const title = result.checks.find((c) => c.id === "title");
    expect(title?.status).toBe("pass");
    expect(title?.detail).toBe("20 characters: Guide &lt;script&gt;");
  });

  it("decodes the meta description once", () => {
    const filler = "A description for search visitors that explains this page.";
    const once = `${filler} &amp; more.`;
    expect(once).toHaveLength(70);
    const result = auditHtml(
      page(`<meta name="description" content="${filler} &amp;amp; more.">`),
      url,
      120,
    );
    expect(result.checks.find((c) => c.id === "description")?.status).toBe("pass");
  });

  it("keeps an ordinary title and description as written", () => {
    const result = auditHtml(
      page(
        '<title>Tom &amp; Jerry — a long enough page title</title><meta content="A useful, informative description for search visitors who want to understand our work." name="description">',
      ),
      url,
      120,
    );
    expect(result.checks.find((c) => c.id === "title")?.detail).toBe(
      "38 characters: Tom & Jerry — a long enough page title",
    );
    expect(result.checks.find((c) => c.id === "description")?.status).toBe("pass");
  });

  it("reads a title whatever the case and whitespace of its tags", () => {
    const result = auditHtml(
      page("<TITLE >A title that is long enough for the check</TITLE >"),
      url,
      120,
    );
    expect(result.checks.find((c) => c.id === "title")?.detail).toBe(
      "41 characters: A title that is long enough for the check",
    );
  });

  it("does not take a title out of a script", () => {
    const result = auditHtml(
      page('<script>var t = "<title>Fake title long enough</title>";</script>'),
      url,
      120,
    );
    const title = result.checks.find((c) => c.id === "title");
    expect(title?.status).toBe("fail");
    expect(title?.detail).toBe("Missing title tag.");
  });
});
