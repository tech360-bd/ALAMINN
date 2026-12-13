import { describe, it, expect } from "vitest";
import {
  KNOWLEDGE_CATEGORIES,
  KNOWLEDGE_LINKS,
  searchKnowledgeLinks,
} from "@/lib/alamin-ai/knowledge-links";

describe("knowledge link catalog", () => {
  it("contains a substantial deduped catalog", () => {
    expect(KNOWLEDGE_LINKS.length).toBeGreaterThanOrEqual(80);
    const urls = KNOWLEDGE_LINKS.map((l) => l.url.replace(/\.git$/, "").replace(/\/$/, ""));
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("every entry has a name, https URL and known category", () => {
    for (const link of KNOWLEDGE_LINKS) {
      expect(link.name.length).toBeGreaterThan(1);
      expect(link.url.startsWith("https://")).toBe(true);
      expect(KNOWLEDGE_CATEGORIES).toContain(link.category);
    }
  });

  it("covers the owner's key areas", () => {
    const cats = new Set(KNOWLEDGE_LINKS.map((l) => l.category));
    for (const expected of [
      "AI Agents & Automation",
      "3D, Avatar & Video",
      "Music & Audio AI",
      "Mobile & On-device AI",
      "CRM & No-Code Platforms",
      "Email, SMS & Messaging",
      "Server & Infrastructure",
      "Free APIs & Local LLMs",
      "Security & Recon",
    ]) {
      expect(cats.has(expected as never), expected).toBe(true);
    }
  });
});

describe("searchKnowledgeLinks", () => {
  it("finds Firecrawl for scraping queries", () => {
    const hits = searchKnowledgeLinks("web scraping crawl firecrawl");
    expect(hits.map((h) => h.name)).toContain("Firecrawl");
  });

  it("finds avatar projects for 3D avatar queries", () => {
    const hits = searchKnowledgeLinks("3d avatar video generation");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((h) => /avatar/i.test(h.name))).toBe(true);
  });

  it("finds SMS gateways for messaging queries", () => {
    const hits = searchKnowledgeLinks("android sms gateway");
    expect(hits.some((h) => /sms/i.test(h.name + " " + h.url))).toBe(true);
  });

  it("returns empty for empty or unrelated queries", () => {
    expect(searchKnowledgeLinks("")).toEqual([]);
    expect(searchKnowledgeLinks("zzzzqqqq")).toEqual([]);
  });

  it("respects the limit", () => {
    expect(searchKnowledgeLinks("ai agent", 3).length).toBeLessThanOrEqual(3);
  });
});
