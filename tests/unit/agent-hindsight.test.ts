import { describe, expect, it } from "vitest";
import {
  distillSessionLessons,
  findRelatedMemory,
  titleSimilarity,
  type HindsightTaskInput,
} from "@/lib/agent/hindsight";

const NOW = new Date("2026-12-26T00:00:00.000Z");

function task(overrides: Partial<HindsightTaskInput>): HindsightTaskInput {
  return {
    id: "t1",
    workflow: "seo-article-draft",
    status: "delivered",
    objective: "Draft an article",
    createdAt: new Date("2026-12-20T00:00:00.000Z"),
    completedAt: new Date("2026-12-20T01:00:00.000Z"),
    ...overrides,
  };
}

describe("titleSimilarity", () => {
  it("is 1 for identical titles and 0 for disjoint ones", () => {
    expect(titleSimilarity("Repeated failures in seo workflow", "Repeated failures in seo workflow")).toBe(1);
    expect(titleSimilarity("alpha beta gamma", "delta epsilon zeta")).toBe(0);
  });

  it("is 0 when either side has no usable tokens", () => {
    expect(titleSimilarity("the and for", "alpha beta")).toBe(0);
    expect(titleSimilarity("", "alpha beta")).toBe(0);
  });
});

describe("findRelatedMemory", () => {
  it("finds the most similar memory above threshold", () => {
    const found = findRelatedMemory("Repeated failures in seo-article-draft workflow", [
      { id: "m1", title: "Repeated failures in seo-article-draft workflow" },
      { id: "m2", title: "Office lunch preferences" },
    ]);
    expect(found?.id).toBe("m1");
  });

  it("returns null when nothing is similar enough", () => {
    expect(
      findRelatedMemory("Repeated failures in seo workflow", [
        { id: "m1", title: "Completely unrelated note" },
      ]),
    ).toBeNull();
  });
});

describe("distillSessionLessons", () => {
  it("returns no proposals for a clean history", () => {
    expect(distillSessionLessons({ tasks: [task({})], memories: [], now: NOW })).toEqual([]);
  });

  it("marks repeated same-workflow failures as proved", () => {
    const lessons = distillSessionLessons({
      tasks: [
        task({ id: "a", status: "failed" }),
        task({ id: "b", status: "failed" }),
        task({ id: "c", status: "delivered" }),
      ],
      memories: [],
      now: NOW,
    });
    const lesson = lessons.find((l) => l.workflow === "seo-article-draft");
    expect(lesson?.evidence).toBe("proved");
    expect(lesson?.occurrences).toBe(2);
    expect(lesson?.action).toBe("create");
  });

  it("marks a single failure as suggested with uncertainty stated", () => {
    const lessons = distillSessionLessons({
      tasks: [task({ id: "a", status: "failed" })],
      memories: [],
      now: NOW,
    });
    expect(lessons).toHaveLength(1);
    expect(lessons[0].evidence).toBe("suggested");
    expect(lessons[0].content).toContain("not yet confirmed");
  });

  it("links proposals to a similar existing memory for update-in-place", () => {
    const lessons = distillSessionLessons({
      tasks: [task({ id: "a", status: "failed" }), task({ id: "b", status: "failed" })],
      memories: [{ id: "mem9", title: "Repeated failures in seo-article-draft workflow" }],
      now: NOW,
    });
    const lesson = lessons.find((l) => l.workflow === "seo-article-draft");
    expect(lesson?.action).toBe("update");
    expect(lesson?.relatedMemoryId).toBe("mem9");
  });

  it("detects repeated slow completions", () => {
    const slow = (id: string) =>
      task({
        id,
        createdAt: new Date("2026-12-20T00:00:00.000Z"),
        completedAt: new Date("2026-12-22T00:00:00.000Z"), // 48h
      });
    const lessons = distillSessionLessons({
      tasks: [slow("a"), slow("b")],
      memories: [],
      now: NOW,
    });
    expect(lessons.some((l) => l.title.includes("Slow completions"))).toBe(true);
  });

  it("detects approvals stuck beyond seven days", () => {
    const lessons = distillSessionLessons({
      tasks: [
        task({
          id: "stuck1",
          workflow: "partnership-proposal",
          status: "awaiting-approval",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
          completedAt: null,
        }),
      ],
      memories: [],
      now: NOW,
    });
    const lesson = lessons.find((l) => l.workflow === "approvals");
    expect(lesson).toBeDefined();
    expect(lesson?.evidence).toBe("suggested");
  });
});
