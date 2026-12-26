import { describe, expect, it } from "vitest";
import {
  groupSavedItems,
  isUsableSessionId,
  mergeSavedItems,
  type LocalSavedItem,
  type ServerSavedItem,
} from "@/lib/higher-study/saved-sync";

const local = (slug: string, savedAt: string, name = slug): LocalSavedItem => ({
  entityType: "university",
  slug,
  name,
  savedAt,
});

const server = (slug: string, savedAt: string, name = slug): ServerSavedItem => ({
  id: `id-${slug}`,
  entityType: "university",
  slug,
  name,
  savedAt,
});

describe("saved-items merge", () => {
  it("lets the server entry win on name conflicts", () => {
    const { merged, missingOnServer } = mergeSavedItems(
      [local("oxford", "2026-01-01T00:00:00Z", "Old Name")],
      [server("oxford", "2026-01-02T00:00:00Z", "University of Oxford")],
      "2026-01-03T00:00:00Z",
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].name).toBe("University of Oxford");
    expect(missingOnServer).toEqual([]);
  });

  it("keeps and backfills local-only items on first sync (no lastSync)", () => {
    const { merged, missingOnServer } = mergeSavedItems(
      [local("mit", "2025-06-01T00:00:00Z")],
      [],
      null,
    );
    expect(merged.map((i) => i.slug)).toEqual(["mit"]);
    expect(missingOnServer.map((i) => i.slug)).toEqual(["mit"]);
  });

  it("keeps local-only items saved after the last sync", () => {
    const { merged, missingOnServer } = mergeSavedItems(
      [local("mit", "2026-02-01T00:00:00Z")],
      [server("oxford", "2026-01-01T00:00:00Z")],
      "2026-01-15T00:00:00Z",
    );
    expect(merged.map((i) => i.slug).sort()).toEqual(["mit", "oxford"]);
    expect(missingOnServer.map((i) => i.slug)).toEqual(["mit"]);
  });

  it("drops local-only items saved at/before the last sync (deleted elsewhere)", () => {
    const { merged, missingOnServer } = mergeSavedItems(
      [local("mit", "2026-01-01T00:00:00Z")],
      [server("oxford", "2026-01-01T00:00:00Z")],
      "2026-01-15T00:00:00Z",
    );
    expect(merged.map((i) => i.slug)).toEqual(["oxford"]);
    expect(missingOnServer).toEqual([]);
  });

  it("unions distinct types without cross-type slug collisions", () => {
    const course: LocalSavedItem = {
      entityType: "course",
      slug: "oxford",
      name: "CS at Oxford",
      savedAt: "2026-02-01T00:00:00Z",
    };
    const { merged } = mergeSavedItems(
      [course],
      [server("oxford", "2026-01-01T00:00:00Z")],
      "2026-01-15T00:00:00Z",
    );
    expect(merged).toHaveLength(2);
  });
});

describe("anonymous session id validation (mirrors the server rules)", () => {
  it("accepts UUIDs and other URL-safe ids", () => {
    expect(isUsableSessionId("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isUsableSessionId("hs-session_1234")).toBe(true);
  });

  it("rejects trivial, placeholder, or malformed ids", () => {
    expect(isUsableSessionId("00000000")).toBe(false);
    expect(isUsableSessionId("aaaaaaaa")).toBe(false);
    expect(isUsableSessionId("null")).toBe(false);
    expect(isUsableSessionId("short")).toBe(false);
    expect(isUsableSessionId("has space in it")).toBe(false);
    expect(isUsableSessionId("x".repeat(129))).toBe(false);
    expect(isUsableSessionId(null)).toBe(false);
    expect(isUsableSessionId(undefined)).toBe(false);
    expect(isUsableSessionId("")).toBe(false);
  });
});

describe("groupSavedItems", () => {
  it("groups by entity type in encounter order", () => {
    const grouped = groupSavedItems([
      { entityType: "course", slug: "a", name: "A", savedAt: "2026-01-01T00:00:00Z" },
      { entityType: "university", slug: "b", name: "B", savedAt: "2026-01-01T00:00:00Z" },
      { entityType: "course", slug: "c", name: "C", savedAt: "2026-01-01T00:00:00Z" },
    ]);
    expect(Object.keys(grouped)).toEqual(["course", "university"]);
    expect(grouped.course.map((i) => i.slug)).toEqual(["a", "c"]);
    expect(grouped.university.map((i) => i.slug)).toEqual(["b"]);
  });
});
