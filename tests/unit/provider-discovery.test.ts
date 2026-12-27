import { describe, expect, it } from "vitest";
import { categorize, ingestHits, runDiscoveryCycle, type RawSearchHit } from "@/lib/ai/provider-discovery";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const T = "2026-12-27T00:00:00.000Z";

describe("ingestHits", () => {
  it("creates pending_review candidates and never enables anything", () => {
    const { candidates } = ingestHits(
      [{ title: "Resend", url: "https://resend.com/pricing", snippet: "3,000 emails a month free" }],
      { knownHosts: new Set(), foundAt: T },
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({ status: "pending_review", category: "email", url: "https://resend.com/", foundAt: T });
  });

  it("rejects non-https, key-resale pages, and known hosts", () => {
    const hits: RawSearchHit[] = [
      { title: "x", url: "http://insecure.example/", snippet: "free email" },
      { title: "Free OpenAI API keys", url: "https://keys.example/", snippet: "get a free openai api key" },
      { title: "Groq", url: "https://groq.com/", snippet: "free llm" },
    ];
    const r = ingestHits(hits, { knownHosts: new Set(["groq.com"]), foundAt: T });
    expect(r.candidates).toHaveLength(0);
    expect(r.rejected.map((x) => x.reason)).toEqual(["not an https URL", "key-resale or leaked-key page", "already known or duplicate"]);
  });

  it("merges duplicates within one run", () => {
    const r = ingestHits(
      [
        { title: "A", url: "https://www.a.dev/x", snippet: "sms" },
        { title: "A again", url: "https://a.dev/y", snippet: "sms" },
      ],
      { knownHosts: new Set(), foundAt: T },
    );
    expect(r.candidates).toHaveLength(1);
    expect(r.rejected[0].reason).toBe("already known or duplicate");
  });

  it("categorizes by content", () => {
    expect(categorize("send sms from your phone")).toBe("sms");
    expect(categorize("free llm inference")).toBe("llm");
    expect(categorize("tts voice api")).toBe("speech");
    expect(categorize("gardening tips")).toBe("other");
  });
});

describe("runDiscoveryCycle", () => {
  it("keeps going when one query fails", async () => {
    const r = await runDiscoveryCycle({
      queries: ["bad", "good"],
      knownHosts: new Set(),
      now: new Date(T),
      search: async (q) => {
        if (q === "bad") throw new Error("upstream 500 with key=abc");
        return [{ title: "Brevo", url: "https://brevo.com/", snippet: "300 emails a day" }];
      },
    });
    expect(r.failedQueries).toEqual(["bad"]);
    expect(r.candidates.map((c) => c.name)).toEqual(["Brevo"]);
  });
});

describe("committed candidate review file", () => {
  const file = JSON.parse(readFileSync(join(process.cwd(), "docs/integrations/free-provider-candidates.json"), "utf8"));
  it("contains only pending_review entries with https sources", () => {
    expect(file.candidates.length).toBeGreaterThan(10);
    for (const c of file.candidates) {
      expect(c.status).toBe("pending_review");
      expect(c.sourceUrl.startsWith("https://")).toBe(true);
      expect(c.url.startsWith("https://")).toBe(true);
    }
  });
});
