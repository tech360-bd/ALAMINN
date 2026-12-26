import { describe, expect, it } from "vitest";
import {
  AI_READINESS_WEIGHTS,
  normalizeAuditDomain,
  scoreAiReadiness,
  type AiReadinessInput,
} from "@/lib/ai/ai-readiness-audit";

const NOW = "2026-12-26T00:00:00.000Z";

const perfectInput: AiReadinessInput = {
  domain: "example.com",
  robotsTxt: "User-agent: *\nAllow: /\n",
  llmsTxt: "# Example\n- [Docs](https://example.com/docs)\n",
  llmsFullTxt: null,
  homepageHtml: [
    "<title>Example</title>",
    '<meta name="description" content="An example site.">',
    '<link rel="canonical" href="https://example.com/">',
    '<meta property="og:title" content="Example">',
    '<script type="application/ld+json">{"@type":"Organization","name":"Example"}</script>',
    '<script type="application/ld+json">{"@type":"WebSite"}</script>',
    '<script type="application/ld+json">{"@type":"WebPage"}</script>',
  ].join("\n"),
  sitemapXml: "<urlset><url><loc>https://example.com/</loc></url></urlset>",
};

describe("normalizeAuditDomain", () => {
  it("accepts bare domains and strips www", () => {
    expect(normalizeAuditDomain("alaminn.info")).toBe("alaminn.info");
    expect(normalizeAuditDomain("www.Alaminn.INFO")).toBe("alaminn.info");
  });

  it("extracts the hostname from URLs", () => {
    expect(normalizeAuditDomain("https://alaminn.info/about?x=1")).toBe(
      "alaminn.info",
    );
  });

  it("rejects IP literals, localhost, and junk", () => {
    expect(normalizeAuditDomain("127.0.0.1")).toBeNull();
    expect(normalizeAuditDomain("10.0.0.5")).toBeNull();
    expect(normalizeAuditDomain("localhost")).toBeNull();
    expect(normalizeAuditDomain("not a domain")).toBeNull();
    expect(normalizeAuditDomain("exa_mple.com")).toBeNull();
    expect(normalizeAuditDomain("")).toBeNull();
    expect(normalizeAuditDomain("a".repeat(260) + ".com")).toBeNull();
  });
});

describe("scoreAiReadiness", () => {
  it("publishes weights that sum to 100", () => {
    const total = AI_READINESS_WEIGHTS.reduce((s, w) => s + w.weight, 0);
    expect(total).toBe(100);
  });

  it("scores a fully-ready domain 100", () => {
    const report = scoreAiReadiness(perfectInput, NOW);
    expect(report.score).toBe(100);
    expect(report.domain).toBe("example.com");
    expect(report.checkedAt).toBe(NOW);
  });

  it("scores total fetch failure 0 with error findings", () => {
    const report = scoreAiReadiness(
      {
        domain: "missing.example.com",
        robotsTxt: null,
        llmsTxt: null,
        llmsFullTxt: null,
        homepageHtml: null,
        sitemapXml: null,
      },
      NOW,
    );
    expect(report.score).toBe(0);
    expect(report.findings.some((f) => f.severity === "error")).toBe(true);
  });

  it("docks the robots category when a tracked bot is disallowed", () => {
    const report = scoreAiReadiness(
      {
        ...perfectInput,
        robotsTxt: "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n",
      },
      NOW,
    );
    const robots = report.categories.find((c) => c.id === "robots");
    // 6 of 7 tracked bots allowed → round(6/7 * 40) = 34
    expect(robots?.earned).toBe(34);
    expect(
      report.findings.some(
        (f) => f.category === "robots" && f.message.includes("GPTBot"),
      ),
    ).toBe(true);
  });

  it("does not treat a wildcard Disallow: / as blocking a named bot", () => {
    const report = scoreAiReadiness(
      { ...perfectInput, robotsTxt: "User-agent: *\nDisallow: /\n" },
      NOW,
    );
    const robots = report.categories.find((c) => c.id === "robots");
    expect(robots?.earned).toBe(40);
  });

  it("gives partial llms credit for a linkless llms.txt", () => {
    const report = scoreAiReadiness(
      { ...perfectInput, llmsTxt: "# Example\nNo links here.\n" },
      NOW,
    );
    const llms = report.categories.find((c) => c.id === "llms");
    expect(llms?.earned).toBe(8); // round(15/2)
  });

  it("credits llms-full.txt when llms.txt is missing", () => {
    const report = scoreAiReadiness(
      {
        ...perfectInput,
        llmsTxt: null,
        llmsFullTxt: "# Full\n[Docs](https://example.com/docs)\n",
      },
      NOW,
    );
    const llms = report.categories.find((c) => c.id === "llms");
    expect(llms?.earned).toBe(10); // round(15 * 0.66)
  });

  it("docks meta points per missing element", () => {
    const report = scoreAiReadiness(
      { ...perfectInput, homepageHtml: "<html><body>hi</body></html>" },
      NOW,
    );
    const meta = report.categories.find((c) => c.id === "meta");
    expect(meta?.earned).toBe(0);
    expect(meta ? report.findings.filter((f) => f.category === "meta").length : 0).toBe(4);
  });

  it("gives no structured credit for malformed JSON-LD", () => {
    const report = scoreAiReadiness(
      {
        ...perfectInput,
        homepageHtml:
          '<title>X</title><script type="application/ld+json">{not json</script>',
      },
      NOW,
    );
    const structured = report.categories.find((c) => c.id === "structured");
    expect(structured?.earned).toBe(0);
  });
});
