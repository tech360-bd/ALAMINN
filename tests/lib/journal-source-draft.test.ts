import { describe, expect, it } from "vitest";
import { extractReadableSourceText, parseYouTubeVideoId } from "@/lib/journal/source-draft";

describe("journal source draft helpers", () => {
  it("extracts bounded readable text and omits executable/non-content blocks", () => {
    const parsed = extractReadableSourceText(`<!doctype html><html><head><title>Original &amp; useful title</title><meta name="description" content="A source summary"></head><body><nav>navigation menu</nav><script>ignore me()</script><main><h1>Visible heading</h1><p>Useful evidence about operations &amp; service quality.</p></main><footer>tracking and footer</footer></body></html>`);
    expect(parsed.title).toBe("Original & useful title");
    expect(parsed.description).toBe("A source summary");
    expect(parsed.text).toContain("Visible heading");
    expect(parsed.text).toContain("operations & service quality");
    expect(parsed.text).not.toMatch(/navigation menu|ignore me|tracking and footer/);
  });

  it("caps extracted content", () => {
    expect(extractReadableSourceText(`<p>${"a".repeat(100)}</p>`, 40).text).toHaveLength(40);
  });

  it.each([
    ["https://youtu.be/abcDEF_1234", "abcDEF_1234"],
    ["https://www.youtube.com/watch?v=abcDEF_1234&t=20", "abcDEF_1234"],
    ["https://m.youtube.com/shorts/abcDEF_1234", "abcDEF_1234"],
    ["https://www.youtube-nocookie.com/embed/abcDEF_1234", "abcDEF_1234"],
    ["https://example.com/watch?v=abcDEF_1234", null],
    ["https://www.youtube.com/watch?v=bad", null],
    ["http://www.youtube.com/watch?v=abcDEF_1234", null],
  ])("recognizes only canonical YouTube video IDs from %s", (url, expected) => {
    expect(parseYouTubeVideoId(url)).toBe(expected);
  });
});
