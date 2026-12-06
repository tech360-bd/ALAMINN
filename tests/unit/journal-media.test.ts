import { describe, expect, it } from "vitest";
import {
  MediaConflictError,
  type MediaClient,
  editorialVisibility,
  familyPostVisibility,
  findMediaReferences,
  galleryUrls,
  mediaUrlsOf,
  privateUploadUrl,
  publicUploadUrl,
  rewritten,
  rewrittenGallery,
  syncMediaForRecord,
  uploadFilename,
} from "@/lib/journal/media";

/**
 * A small in-memory stand-in for the Prisma client: enough of the query
 * surface `src/lib/journal/media.ts` uses to exercise the privacy rules
 * without a database.
 */
type Row = Record<string, unknown>;

function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, condition]) => {
    if (key === "OR") {
      return (condition as Row[]).some((part) => matches(row, part));
    }
    const actual = row[key];
    if (condition && typeof condition === "object" && !Array.isArray(condition)) {
      const filter = condition as { contains?: string; in?: string[] };
      if (filter.contains !== undefined) return String(actual ?? "").includes(filter.contains);
      if (filter.in !== undefined) return filter.in.includes(String(actual));
      return false;
    }
    return actual === condition;
  });
}

function table(rows: Row[]) {
  return {
    rows,
    findMany: async ({ where }: { where?: Row } = {}) => rows.filter((row) => matches(row, where)),
    findFirst: async ({ where }: { where?: Row } = {}) => rows.find((row) => matches(row, where)) ?? null,
    findUnique: async ({ where }: { where: Row }) => rows.find((row) => matches(row, where)) ?? null,
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const row = rows.find((entry) => matches(entry, where));
      if (!row) throw new Error("row not found");
      Object.assign(row, data);
      return row;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = rows.filter((row) => matches(row, where));
      found.forEach((row) => Object.assign(row, data));
      return { count: found.length };
    },
  };
}

function fakeClient(seed: Partial<Record<keyof MediaClient, Row[]>> = {}) {
  const client = {
    article: table(seed.article ?? []),
    caseStudy: table(seed.caseStudy ?? []),
    familyPost: table(seed.familyPost ?? []),
    familyMember: table(seed.familyMember ?? []),
    familyPage: table(seed.familyPage ?? []),
    cmsEntry: table(seed.cmsEntry ?? []),
    mediaAsset: table(seed.mediaAsset ?? []),
  };
  return client as unknown as MediaClient & typeof client;
}

const NAME = "1700000000-family.jpg";
const PUBLIC_URL = publicUploadUrl(NAME);
const PRIVATE_URL = privateUploadUrl(NAME);

const asset = (visibility: "public" | "unlisted" | "private") => ({
  id: "asset-1",
  url: visibility === "private" ? PRIVATE_URL : PUBLIC_URL,
  visibility,
});

describe("upload addresses", () => {
  it("recognizes this site's uploads and nothing else", () => {
    expect(uploadFilename(PUBLIC_URL)).toBe(NAME);
    expect(uploadFilename(PRIVATE_URL)).toBe(NAME);
    expect(uploadFilename("/sections/insights.jpg")).toBeNull();
    expect(uploadFilename("https://example.com/a.jpg")).toBeNull();
    expect(uploadFilename("/uploads/../secret")).toBeNull();
    expect(uploadFilename("/uploads/a/b.jpg")).toBeNull();
    expect(uploadFilename("/uploads/")).toBeNull();
    expect(uploadFilename(null)).toBeNull();
  });

  it("applies the rewrites of a sync to addresses and galleries", () => {
    const rewrites = { [PRIVATE_URL]: PUBLIC_URL };
    expect(rewritten(PRIVATE_URL, rewrites)).toBe(PUBLIC_URL);
    expect(rewritten("/sections/a.jpg", rewrites)).toBe("/sections/a.jpg");
    expect(rewritten(null, rewrites)).toBeNull();
    expect(rewrittenGallery(JSON.stringify([{ url: PRIVATE_URL, alt: "A", focus: null }]), rewrites)).toBe(
      JSON.stringify([{ url: PUBLIC_URL, alt: "A", focus: null }]),
    );
    expect(galleryUrls(JSON.stringify([{ url: "/a" }, { url: "/b" }]))).toEqual(["/a", "/b"]);
    expect(mediaUrlsOf("/a", null, undefined, "  ", "/b")).toEqual(["/a", "/b"]);
  });
});

describe("how visible a record is for its pictures", () => {
  it("treats anything not published as private", () => {
    expect(editorialVisibility("published", "public")).toBe("public");
    expect(editorialVisibility("published", "unlisted")).toBe("unlisted");
    expect(editorialVisibility("published", "private")).toBe("private");
    expect(editorialVisibility("draft", "public")).toBe("private");
    expect(editorialVisibility("archived", "public")).toBe("private");
  });

  it("requires the owner's approval for a family story", () => {
    const base = { status: "published", visibility: "public" };
    expect(familyPostVisibility({ ...base, ownerApproved: true })).toBe("public");
    expect(familyPostVisibility({ ...base, ownerApproved: false })).toBe("private");
    expect(familyPostVisibility({ status: "draft", visibility: "public", ownerApproved: true })).toBe("private");
    expect(familyPostVisibility({ status: "published", visibility: "unlisted", ownerApproved: true })).toBe("unlisted");
  });
});

describe("who uses a picture", () => {
  it("finds every record that uses it, with the visibility of that record", async () => {
    const client = fakeClient({
      article: [
        { id: "a1", title: "Public article", status: "published", visibility: "public", coverMedia: PUBLIC_URL, gallery: null },
        { id: "a2", title: "Draft", status: "draft", visibility: "public", coverMedia: null, gallery: JSON.stringify([{ url: PUBLIC_URL }]) },
        { id: "a3", title: "Other", status: "published", visibility: "public", coverMedia: "/sections/a.jpg", gallery: null },
      ],
      caseStudy: [{ id: "c1", title: "Study", status: "published", visibility: "unlisted", coverImage: PUBLIC_URL }],
      familyPost: [
        { id: "f1", title: "Approved story", status: "published", visibility: "public", ownerApproved: true, imageUrl: PUBLIC_URL, gallery: null },
        { id: "f2", title: "Unapproved story", status: "published", visibility: "public", ownerApproved: false, imageUrl: PUBLIC_URL, gallery: null },
      ],
      familyMember: [{ id: "m1", name: "Member", visible: true, photoUrl: PUBLIC_URL, page: { visibility: "public" } }],
      familyPage: [{ id: "family", title: "Family", visibility: "hidden", heroImage: PUBLIC_URL }],
      cmsEntry: [{ id: "e1", title: "Page", status: "published", visibility: "public", body: `See ${PUBLIC_URL} here` }],
    });

    const refs = await findMediaReferences(client, PUBLIC_URL);
    expect(refs.map((ref) => `${ref.kind}:${ref.id}:${ref.visibility}`).sort()).toEqual([
      "article:a1:public",
      "article:a2:private",
      "caseStudy:c1:unlisted",
      "cmsEntry:e1:public",
      "familyMember:m1:public",
      "familyPage:family:private",
      "familyPost:f1:public",
      "familyPost:f2:private",
    ]);

    const without = await findMediaReferences(client, PUBLIC_URL, (ref) => ref.kind === "article");
    expect(without.some((ref) => ref.kind === "article")).toBe(false);
  });
});

describe("bringing pictures into line with a record's visibility", () => {
  it("makes a private picture public when the record is published", async () => {
    const client = fakeClient({ mediaAsset: [asset("private")] });
    const moves: [string, string][] = [];
    const result = await syncMediaForRecord(client, {
      urls: [PRIVATE_URL],
      visibility: "public",
      moveFile: async (filename, to) => {
        moves.push([filename, to]);
      },
    });
    expect(moves).toEqual([[NAME, "public"]]);
    expect(client.mediaAsset.rows[0]).toMatchObject({ url: PUBLIC_URL, visibility: "public" });
    expect(result.rewrites).toEqual({ [PRIVATE_URL]: PUBLIC_URL });
    expect(result.warnings).toEqual([]);
  });

  it("refuses to publish a picture that a private record also uses", async () => {
    const client = fakeClient({
      mediaAsset: [asset("private")],
      article: [
        { id: "a1", title: "Private draft", status: "draft", visibility: "private", coverMedia: PRIVATE_URL, gallery: null },
      ],
    });
    const moves: string[] = [];
    await expect(
      syncMediaForRecord(client, {
        urls: [PRIVATE_URL],
        visibility: "public",
        moveFile: async (_filename, to) => {
          moves.push(to);
        },
      }),
    ).rejects.toBeInstanceOf(MediaConflictError);
    expect(moves).toEqual([]);
    expect(client.mediaAsset.rows[0].url).toBe(PRIVATE_URL);
  });

  it("moves a picture back to the private folder when the record becomes private", async () => {
    const client = fakeClient({ mediaAsset: [asset("public")] });
    const moves: [string, string][] = [];
    const result = await syncMediaForRecord(client, {
      urls: [PUBLIC_URL],
      visibility: "private",
      moveFile: async (filename, to) => {
        moves.push([filename, to]);
      },
    });
    expect(moves).toEqual([[NAME, "private"]]);
    expect(client.mediaAsset.rows[0]).toMatchObject({ url: PRIVATE_URL, visibility: "private" });
    expect(result.rewrites).toEqual({ [PUBLIC_URL]: PRIVATE_URL });
  });

  it("keeps a picture public when a public record still uses it, and says so", async () => {
    const client = fakeClient({
      mediaAsset: [asset("public")],
      article: [
        { id: "a1", title: "Public article", status: "published", visibility: "public", coverMedia: PUBLIC_URL, gallery: null },
      ],
    });
    const moves: string[] = [];
    const result = await syncMediaForRecord(client, {
      urls: [PUBLIC_URL],
      visibility: "private",
      moveFile: async (_filename, to) => {
        moves.push(to);
      },
    });
    expect(moves).toEqual([]);
    expect(client.mediaAsset.rows[0].url).toBe(PUBLIC_URL);
    expect(result.rewrites).toEqual({});
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("Public article");
  });

  it("rewrites the other private records that use a picture it moves", async () => {
    const gallery = JSON.stringify([{ url: PRIVATE_URL, alt: "A", focus: null }]);
    const client = fakeClient({
      mediaAsset: [asset("private")],
      article: [
        { id: "a1", title: "Private draft", status: "draft", visibility: "private", coverMedia: PRIVATE_URL, gallery },
      ],
      familyPost: [
        { id: "f1", title: "Unapproved story", status: "published", visibility: "public", ownerApproved: false, imageUrl: PRIVATE_URL, gallery: null },
      ],
      cmsEntry: [{ id: "e1", title: "Draft page", status: "draft", visibility: "public", body: `![x](${PRIVATE_URL})` }],
    });
    // The draft article and the unapproved story are excluded as "the record
    // being saved" would be; here a public case study is saved instead.
    await syncMediaForRecord(client, {
      urls: [PRIVATE_URL],
      visibility: "public",
      exclude: (ref) => ref.id === "a1" || ref.id === "f1" || ref.id === "e1",
      moveFile: async () => {},
    });
    // The excluded records are not counted as "other" references, so nothing
    // blocks the move and nothing is rewritten.
    expect(client.mediaAsset.rows[0].url).toBe(PUBLIC_URL);

    const second = fakeClient({
      mediaAsset: [asset("private")],
      article: [
        { id: "a1", title: "Private draft", status: "draft", visibility: "private", coverMedia: PRIVATE_URL, gallery },
      ],
      familyPost: [
        { id: "f1", title: "Unapproved story", status: "published", visibility: "public", ownerApproved: false, imageUrl: PRIVATE_URL, gallery: null },
      ],
      cmsEntry: [{ id: "e1", title: "Draft page", status: "draft", visibility: "public", body: `![x](${PRIVATE_URL})` }],
    });
    // Demoting from a public record: the private records that share the
    // picture have their addresses rewritten so they keep working.
    second.mediaAsset.rows[0].url = PUBLIC_URL;
    const result = await syncMediaForRecord(second, {
      urls: [PUBLIC_URL],
      visibility: "private",
      exclude: () => false,
      moveFile: async () => {},
    });
    expect(result.rewrites).toEqual({ [PUBLIC_URL]: PRIVATE_URL });
    expect(second.article.rows[0].coverMedia).toBe(PRIVATE_URL);
    expect(JSON.parse(String(second.article.rows[0].gallery))[0].url).toBe(PRIVATE_URL);
    expect(second.familyPost.rows[0].imageUrl).toBe(PRIVATE_URL);
    expect(second.cmsEntry.rows[0].body).toBe(`![x](${PRIVATE_URL})`);
  });

  it("leaves static files, external pictures and unknown uploads alone", async () => {
    const client = fakeClient({ mediaAsset: [asset("public")] });
    const moves: string[] = [];
    const result = await syncMediaForRecord(client, {
      urls: ["/sections/insights.jpg", "https://example.com/a.jpg", "/uploads/unknown.jpg", null],
      visibility: "private",
      moveFile: async (_filename, to) => {
        moves.push(to);
      },
    });
    expect(moves).toEqual([]);
    expect(result).toEqual({ rewrites: {}, warnings: [] });
    expect(client.mediaAsset.rows[0].url).toBe(PUBLIC_URL);
  });

  it("treats each picture once even when the record lists it twice", async () => {
    const client = fakeClient({ mediaAsset: [asset("private")] });
    const moves: string[] = [];
    await syncMediaForRecord(client, {
      urls: [PRIVATE_URL, PRIVATE_URL],
      visibility: "public",
      moveFile: async (_filename, to) => {
        moves.push(to);
      },
    });
    expect(moves).toEqual(["public"]);
  });

  it("follows a family story: private until the owner approves it", async () => {
    const client = fakeClient({ mediaAsset: [asset("public")] });
    const moves: string[] = [];
    await syncMediaForRecord(client, {
      urls: [PUBLIC_URL],
      visibility: familyPostVisibility({ status: "published", visibility: "public", ownerApproved: false }),
      moveFile: async (_filename, to) => {
        moves.push(to);
      },
    });
    expect(moves).toEqual(["private"]);
    expect(client.mediaAsset.rows[0]).toMatchObject({ url: PRIVATE_URL, visibility: "private" });
  });
});
