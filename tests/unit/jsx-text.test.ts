/**
 * The JSX text reader the hero guard uses (`tests/support/jsx-text.ts`).
 *
 * It has to leave no tag behind, however the tags are nested or broken, and
 * it has to keep ordinary text that only looks like markup.
 */
import { describe, expect, it } from "vitest";
import { renderedText, stripTags } from "../support/jsx-text";

describe("stripTags", () => {
  it("removes adjacent and nested tags", () => {
    expect(stripTags("<span>a</span><span>b</span>")).toBe("ab");
    expect(stripTags("<span><b><i>x</i></b></span>")).toBe("x");
    expect(stripTags("before<br />after")).toBe("beforeafter");
    expect(stripTags("<>fragment</>")).toBe("fragment");
    expect(stripTags("no tags")).toBe("no tags");
  });

  it("removes a tag that reappears once another is removed", () => {
    // One pass would leave "<script>alert(1)".
    expect(stripTags("<<b>script>alert(1)</script>")).toBe("alert(1)");
    expect(stripTags("<<script>script>alert(1)</script>")).toBe("alert(1)");
    expect(stripTags("<<<i>b>script>alert(1)</script>")).toBe("alert(1)");
    expect(stripTags("<scr<b>ipt>alert(1)</scr<b>ipt>")).toBe("alert(1)");
    for (const source of [
      "<<b>script>alert(1)</script>",
      "<<script>script>alert(1)</script>",
      "<<<i>b>script>alert(1)</script>",
      "<scr<b>ipt>alert(1)</scr<b>ipt>",
    ]) {
      expect(stripTags(source), source).not.toContain("<");
    }
  });

  it("reads a tag whose attribute contains angle brackets as one tag", () => {
    expect(stripTags('<span title="a > b">x</span>')).toBe("x");
    expect(stripTags("<span title='a < b'>x</span>")).toBe("x");
    expect(stripTags('<span title="a <b> c">x</span>')).toBe("x");
    expect(stripTags("<span data-x={a > b ? 1 : 2}>x</span>")).toBe("x");
    expect(stripTags('<button onClick={() => open("a > b")}>x</button>')).toBe("x");
    expect(stripTags("<button onClick={() => f({ a: { b: 1 } })}>x</button>")).toBe("x");
    expect(stripTags("<span title={`a > ${b}`}>x</span>")).toBe("x");
  });

  it("keeps ordinary text that only looks like markup", () => {
    expect(stripTags("2 < 3 and 4 > 3")).toBe("2 < 3 and 4 > 3");
    expect(stripTags("a < b")).toBe("a < b");
    expect(stripTags("5 > 4")).toBe("5 > 4");
    expect(stripTags("x <= y")).toBe("x <= y");
  });

  it("keeps a tag that is not complete, so a broken source fails the comparison", () => {
    expect(stripTags("text<span")).toBe("text<span");
    expect(stripTags("text</span")).toBe("text</span");
    // The opening tag has an unterminated string, so it is kept; the closing
    // tag after it is still a tag.
    expect(stripTags('<span title="abc>x</span>')).toBe('<span title="abc>x');
    expect(stripTags("<span title={a > b>x</span>")).toBe("<span title={a > b>x");
  });
});

describe("renderedText", () => {
  it("applies the JSX spacing rules", () => {
    expect(
      renderedText("<span>Hello</span>{\" \"}\n<span>world</span>"),
    ).toBe("Hello world");
    expect(renderedText("<span>\n  <span>x</span>\n</span>")).toBe("x");
    expect(renderedText("  spaced   out  ")).toBe("spaced out");
  });

  it("reads the hero headline the way the page shows it", () => {
    const h1 = `
            <span className="block">Transforming Strategy Into</span>{" "}
            <span className="block">
              <span className="hero-text-connected">Scalable Operations</span>,
              Growth and{" "}
              <span className="hero-text-intelligent">Intelligent</span> Systems
            </span>
    `;
    expect(renderedText(h1)).toBe(
      "Transforming Strategy Into Scalable Operations, Growth and Intelligent Systems",
    );
  });

  it("returns an empty string for markup without text", () => {
    expect(renderedText("<span></span>")).toBe("");
    expect(renderedText("")).toBe("");
  });
});
