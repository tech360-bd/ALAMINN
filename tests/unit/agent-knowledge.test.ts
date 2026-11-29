import { describe, expect, it } from "vitest";
import { MAX_AGENT_KNOWLEDGE_EXCERPT_LENGTH, rankAgentKnowledgeDocuments } from "@/lib/agent/knowledge";

const updatedAt = new Date("2026-11-01T00:00:00.000Z");

describe("canonical Agent private knowledge retrieval", () => {
  it("ranks relevant owner-supplied English and Bangla reference excerpts deterministically", () => {
    const ranked = rankAgentKnowledgeDocuments([
      {
        id: "unrelated",
        title: "Office hours",
        sourceLabel: "Handbook",
        language: "en",
        content: "The office opens at nine every weekday.",
        updatedAt,
      },
      {
        id: "scholarship",
        title: "Scholarship and tuition funding",
        sourceLabel: "University guide",
        language: "en",
        content: "Eligible applicants may receive tuition support. The handbook says the scholarship does not cover travel costs.",
        updatedAt,
      },
      {
        id: "bangla",
        title: "বৃত্তির আবেদনের নির্দেশিকা",
        sourceLabel: "নিজস্ব নোট",
        language: "bn",
        content: "বৃত্তির আবেদনের শেষ তারিখ ১৫ জুন। আবেদনের সঙ্গে প্রয়োজনীয় কাগজপত্র জমা দিতে হবে।",
        updatedAt,
      },
    ], "বৃত্তির আবেদনের শেষ তারিখ কবে?");

    expect(ranked.map((entry) => entry.id)).toEqual(["bangla"]);
    expect(ranked[0]).toMatchObject({ title: "বৃত্তির আবেদনের নির্দেশিকা", sourceLabel: "নিজস্ব নোট", language: "bn" });
    expect(ranked[0].excerpt).toContain("১৫ জুন");
  });

  it("selects a relevant paragraph from long content and bounds model context", () => {
    const irrelevant = "A long background section with no reference to the user's tuition question. ".repeat(40);
    const relevant = "Tuition funding: eligible applicants receive support for tuition costs; travel is excluded. ".repeat(40);
    const ranked = rankAgentKnowledgeDocuments([{
      id: "long",
      title: "Funding details",
      sourceLabel: "Saved handbook",
      language: "en",
      content: `${irrelevant}\n\n${relevant}`,
      updatedAt,
    }], "What tuition funding is available?");

    expect(ranked).toHaveLength(1);
    expect(ranked[0].excerpt.length).toBeLessThanOrEqual(MAX_AGENT_KNOWLEDGE_EXCERPT_LENGTH + 2);
    expect(ranked[0].excerpt).toContain("eligible applicants receive support");
    expect(ranked[0].excerpt).not.toContain("long background section");
  });

  it("does not return arbitrary documents for blank, punctuation-only, or unmatched queries", () => {
    const documents = [{
      id: "one",
      title: "A handbook",
      sourceLabel: "User provided",
      language: "und",
      content: "This document contains a sufficiently long reference body.",
      updatedAt,
    }];
    expect(rankAgentKnowledgeDocuments(documents, "   ")).toEqual([]);
    expect(rankAgentKnowledgeDocuments(documents, "!? #")).toEqual([]);
    expect(rankAgentKnowledgeDocuments(documents, "unrelated travel visa question")).toEqual([]);
  });
});
