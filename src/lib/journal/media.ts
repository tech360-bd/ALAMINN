/**
 * Picture privacy for journal content.
 * -----------------------------------
 * A picture uploaded for a private story must not be readable by anyone
 * who guesses its address. Uploads therefore live in two folders:
 *
 *   <storage>/public   served to everyone at /uploads/<name>
 *   <storage>/private  served only to an authenticated admin at
 *                      /api/v1/admin/uploads/<name>
 *
 * Whenever a record that uses pictures is saved, `syncMediaForRecord`
 * moves each picture to the folder that matches the strictest visibility
 * among every record that uses it, and hands back the new addresses for
 * the caller to store. Nothing is ever published by this module on its
 * own: it only follows the visibility the caller was explicitly given.
 */
import type { PrismaClient } from "@prisma/client";
import { access, mkdir, rename } from "node:fs/promises";
import { resolve, sep } from "node:path";
import {
  PRIVATE_UPLOAD_PREFIX,
  PUBLIC_UPLOAD_PREFIX,
  resolveUploadStorageDir,
} from "@/lib/upload-storage";
import {
  type GalleryItem,
  type Visibility,
  isReachable,
  normalizeVisibility,
  parseGallery,
  serializeGallery,
} from "./visibility";

export type MediaClient = Pick<
  PrismaClient,
  "article" | "caseStudy" | "familyPost" | "familyMember" | "familyPage" | "cmsEntry" | "mediaAsset"
>;

export type MediaRefKind =
  | "article"
  | "caseStudy"
  | "familyPost"
  | "familyMember"
  | "familyPage"
  | "cmsEntry";

/** One record that uses a picture, and how visible that record is. */
export interface MediaRef {
  kind: MediaRefKind;
  id: string;
  label: string;
  visibility: Visibility;
}

export interface MediaSyncResult {
  /** Old address → new address, for the fields the caller is about to store. */
  rewrites: Record<string, string>;
  /** Pictures that stay public because a public record also uses them. */
  warnings: string[];
}

/** Saving would expose (or break) a picture another record also uses. */
export class MediaConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaConflictError";
  }
}

// ─── Addresses ───────────────────────────────────────────────────────────

const FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,160}$/;

/** The stored file name of one of this site's uploads, or null. */
export function uploadFilename(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const value = url.trim();
  const prefix = value.startsWith(PUBLIC_UPLOAD_PREFIX)
    ? PUBLIC_UPLOAD_PREFIX
    : value.startsWith(PRIVATE_UPLOAD_PREFIX)
      ? PRIVATE_UPLOAD_PREFIX
      : null;
  if (!prefix) return null;
  const name = value.slice(prefix.length);
  if (name.includes("/") || name.includes("..") || !FILENAME_RE.test(name)) return null;
  return name;
}

export function publicUploadUrl(filename: string): string {
  return `${PUBLIC_UPLOAD_PREFIX}${filename}`;
}

export function privateUploadUrl(filename: string): string {
  return `${PRIVATE_UPLOAD_PREFIX}${filename}`;
}

/** The address after applying the rewrites of a sync. */
export function rewritten(url: string | null, rewrites: Record<string, string>): string | null {
  if (url === null) return null;
  return rewrites[url] ?? url;
}

export function rewrittenGallery(
  gallery: string | null | undefined,
  rewrites: Record<string, string>,
): string {
  return serializeGallery(
    parseGallery(gallery).map((item) => ({ ...item, url: rewrites[item.url] ?? item.url })),
  );
}

// ─── How visible a record is ─────────────────────────────────────────────

/** Articles, case studies and CMS entries share one rule. */
export function editorialVisibility(status: string, visibility: string): Visibility {
  if (status !== "published") return "private";
  return normalizeVisibility(visibility);
}

/** A family story also needs the owner's approval. */
export function familyPostVisibility(post: {
  status: string;
  visibility: string;
  ownerApproved: boolean;
}): Visibility {
  if (post.status !== "published" || !post.ownerApproved) return "private";
  return normalizeVisibility(post.visibility);
}

function describe(ref: MediaRef): string {
  const kind =
    ref.kind === "article"
      ? "article"
      : ref.kind === "caseStudy"
        ? "case study"
        : ref.kind === "familyPost"
          ? "family story"
          : ref.kind === "familyMember"
            ? "family member"
            : ref.kind === "familyPage"
              ? "family page"
              : "CMS entry";
  return `${kind} “${ref.label}”`;
}

// ─── Who uses a picture ──────────────────────────────────────────────────

/**
 * Every record that uses `url`, with the visibility that record has for
 * its pictures. `exclude` leaves out the record currently being saved.
 */
export async function findMediaReferences(
  client: MediaClient,
  url: string,
  exclude?: (ref: { kind: MediaRefKind; id: string }) => boolean,
): Promise<MediaRef[]> {
  const [articles, caseStudies, familyPosts, familyMembers, familyPages, cmsEntries] =
    await Promise.all([
      client.article.findMany({
        where: { OR: [{ coverMedia: url }, { gallery: { contains: url } }] },
        select: {
          id: true,
          title: true,
          status: true,
          visibility: true,
          coverMedia: true,
          gallery: true,
        },
      }),
      client.caseStudy.findMany({
        where: { coverImage: url },
        select: { id: true, title: true, status: true, visibility: true },
      }),
      client.familyPost.findMany({
        where: { OR: [{ imageUrl: url }, { gallery: { contains: url } }] },
        select: {
          id: true,
          title: true,
          status: true,
          visibility: true,
          ownerApproved: true,
          imageUrl: true,
          gallery: true,
        },
      }),
      client.familyMember.findMany({
        where: { photoUrl: url },
        select: { id: true, name: true, visible: true, page: { select: { visibility: true } } },
      }),
      client.familyPage.findMany({
        where: { heroImage: url },
        select: { id: true, title: true, visibility: true },
      }),
      client.cmsEntry.findMany({
        where: { body: { contains: url } },
        select: { id: true, title: true, status: true, visibility: true },
      }),
    ]);

  const refs: MediaRef[] = [];
  const add = (kind: MediaRefKind, id: string, label: string, visibility: Visibility) => {
    if (exclude?.({ kind, id })) return;
    refs.push({ kind, id, label, visibility });
  };

  for (const article of articles) {
    const uses =
      article.coverMedia === url ||
      parseGallery(article.gallery).some((item) => item.url === url);
    if (uses) {
      add("article", article.id, article.title, editorialVisibility(article.status, article.visibility));
    }
  }
  for (const study of caseStudies) {
    add("caseStudy", study.id, study.title, editorialVisibility(study.status, study.visibility));
  }
  for (const post of familyPosts) {
    const uses =
      post.imageUrl === url || parseGallery(post.gallery).some((item) => item.url === url);
    if (uses) add("familyPost", post.id, post.title, familyPostVisibility(post));
  }
  for (const member of familyMembers) {
    const shown = member.visible && member.page.visibility !== "hidden";
    add("familyMember", member.id, member.name, shown ? "public" : "private");
  }
  for (const page of familyPages) {
    add("familyPage", page.id, page.title, page.visibility === "hidden" ? "private" : "public");
  }
  for (const entry of cmsEntries) {
    add("cmsEntry", entry.id, entry.title, editorialVisibility(entry.status, entry.visibility));
  }
  return refs;
}

// ─── Moving a picture between the two folders ────────────────────────────

export type MoveFile = (filename: string, to: "public" | "private") => Promise<void>;

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Move one upload into the public or the private folder. */
export function createFileMover(storageDir = resolveUploadStorageDir()): MoveFile {
  return async (filename, to) => {
    if (!FILENAME_RE.test(filename) || filename.includes("..")) {
      throw new Error("Invalid upload name.");
    }
    const fromDir = resolve(storageDir, to === "public" ? "private" : "public");
    const toDir = resolve(storageDir, to);
    const from = resolve(fromDir, filename);
    const destination = resolve(toDir, filename);
    if (!from.startsWith(fromDir + sep) || !destination.startsWith(toDir + sep)) {
      throw new Error("Invalid storage path.");
    }
    if (await fileExists(destination)) return;
    if (!(await fileExists(from))) return;
    await mkdir(toDir, { recursive: true });
    await rename(from, destination);
  };
}

// ─── Rewriting the other records ─────────────────────────────────────────

/** The part of the private prefix that comes before the public prefix. */
const PRIVATE_PREFIX_HEAD = PRIVATE_UPLOAD_PREFIX.slice(
  0,
  PRIVATE_UPLOAD_PREFIX.length - PUBLIC_UPLOAD_PREFIX.length,
);

/**
 * Replace every stand-alone occurrence of `oldUrl`. The private address
 * ends with the public address, so a plain replace of the public address
 * would also rewrite the private addresses that are already in the text.
 */
function replaceAddress(text: string, oldUrl: string, newUrl: string): string {
  const guard = oldUrl.startsWith(PUBLIC_UPLOAD_PREFIX) ? PRIVATE_PREFIX_HEAD : "";
  let out = "";
  let from = 0;
  for (;;) {
    const at = text.indexOf(oldUrl, from);
    if (at === -1) break;
    const insidePrivateAddress = guard !== "" && text.slice(0, at).endsWith(guard);
    out += text.slice(from, at) + (insidePrivateAddress ? oldUrl : newUrl);
    from = at + oldUrl.length;
  }
  return out + text.slice(from);
}

async function rewriteReference(
  client: MediaClient,
  ref: MediaRef,
  oldUrl: string,
  newUrl: string,
): Promise<void> {
  const galleryWith = (gallery: string | null | undefined): string | null => {
    if (!gallery || !gallery.includes(oldUrl)) return null;
    const items: GalleryItem[] = parseGallery(gallery).map((item) =>
      item.url === oldUrl ? { ...item, url: newUrl } : item,
    );
    return serializeGallery(items);
  };

  switch (ref.kind) {
    case "article": {
      const row = await client.article.findUnique({
        where: { id: ref.id },
        select: { coverMedia: true, gallery: true },
      });
      if (!row) return;
      const data: { coverMedia?: string; gallery?: string } = {};
      if (row.coverMedia === oldUrl) data.coverMedia = newUrl;
      const gallery = galleryWith(row.gallery);
      if (gallery !== null) data.gallery = gallery;
      if (Object.keys(data).length > 0) await client.article.update({ where: { id: ref.id }, data });
      return;
    }
    case "caseStudy": {
      await client.caseStudy.updateMany({ where: { id: ref.id, coverImage: oldUrl }, data: { coverImage: newUrl } });
      return;
    }
    case "familyPost": {
      const row = await client.familyPost.findUnique({
        where: { id: ref.id },
        select: { imageUrl: true, gallery: true },
      });
      if (!row) return;
      const data: { imageUrl?: string; gallery?: string } = {};
      if (row.imageUrl === oldUrl) data.imageUrl = newUrl;
      const gallery = galleryWith(row.gallery);
      if (gallery !== null) data.gallery = gallery;
      if (Object.keys(data).length > 0) await client.familyPost.update({ where: { id: ref.id }, data });
      return;
    }
    case "familyMember": {
      await client.familyMember.updateMany({ where: { id: ref.id, photoUrl: oldUrl }, data: { photoUrl: newUrl } });
      return;
    }
    case "familyPage": {
      await client.familyPage.updateMany({ where: { id: ref.id, heroImage: oldUrl }, data: { heroImage: newUrl } });
      return;
    }
    case "cmsEntry": {
      const row = await client.cmsEntry.findUnique({ where: { id: ref.id }, select: { body: true } });
      if (!row || !row.body.includes(oldUrl)) return;
      const body = replaceAddress(row.body, oldUrl, newUrl);
      if (body !== row.body) await client.cmsEntry.update({ where: { id: ref.id }, data: { body } });
      return;
    }
  }
}

// ─── The sync ────────────────────────────────────────────────────────────

/**
 * Bring the pictures of one record into line with its visibility.
 *
 * @param urls        every picture address the record being saved will use
 * @param visibility  how visible that record is once saved (see
 *                    `editorialVisibility` / `familyPostVisibility`)
 * @param exclude     leaves the record being saved out of the reference scan
 *
 * A picture that a public or unlisted record uses is moved to the public
 * folder; a picture only private records use is moved to the private
 * folder. When both kinds use the same picture the public record keeps
 * working: the picture stays public and the private save gets a warning.
 * Publishing a picture that another *private* record also uses is refused,
 * because that would expose the private record's picture.
 */
export async function syncMediaForRecord(
  client: MediaClient,
  options: {
    urls: readonly (string | null | undefined)[];
    visibility: Visibility;
    exclude?: (ref: { kind: MediaRefKind; id: string }) => boolean;
    moveFile?: MoveFile;
  },
): Promise<MediaSyncResult> {
  const moveFile = options.moveFile ?? createFileMover();
  const rewrites: Record<string, string> = {};
  const warnings: string[] = [];
  const seen = new Set<string>();

  for (const raw of options.urls) {
    const filename = uploadFilename(raw);
    if (!filename || seen.has(filename)) continue;
    seen.add(filename);

    const publicAddress = publicUploadUrl(filename);
    const privateAddress = privateUploadUrl(filename);
    const asset = await client.mediaAsset.findFirst({
      where: { url: { in: [publicAddress, privateAddress] } },
      select: { id: true, url: true },
    });
    if (!asset) continue; // a file in public/ or an external picture

    const others = await findMediaReferences(client, asset.url, options.exclude);
    const recordIsShared = isReachable(options.visibility);

    if (recordIsShared) {
      if (asset.url === publicAddress) continue;
      const privateOthers = others.filter((ref) => ref.visibility === "private");
      if (privateOthers.length > 0) {
        throw new MediaConflictError(
          `The picture “${filename}” is also used by the private ${describe(privateOthers[0])}. ` +
            "Give this record its own picture, or change that record first.",
        );
      }
      await moveFile(filename, "public");
      await client.mediaAsset.update({
        where: { id: asset.id },
        data: { url: publicAddress, visibility: options.visibility },
      });
      rewrites[privateAddress] = publicAddress;
      for (const ref of others) await rewriteReference(client, ref, privateAddress, publicAddress);
      continue;
    }

    if (asset.url === privateAddress) continue;
    const sharedOthers = others.filter((ref) => isReachable(ref.visibility));
    if (sharedOthers.length > 0) {
      warnings.push(
        `The picture “${filename}” stays public because the ${describe(sharedOthers[0])} also uses it.`,
      );
      continue;
    }
    await moveFile(filename, "private");
    await client.mediaAsset.update({
      where: { id: asset.id },
      data: { url: privateAddress, visibility: "private" },
    });
    rewrites[publicAddress] = privateAddress;
    for (const ref of others) await rewriteReference(client, ref, publicAddress, privateAddress);
  }

  return { rewrites, warnings };
}

/** Every picture address a record uses, for passing to the sync. */
export function mediaUrlsOf(...values: (string | null | undefined)[]): string[] {
  return values.filter((value): value is string => typeof value === "string" && value.trim() !== "");
}

/** The picture addresses inside a stored gallery. */
export function galleryUrls(gallery: string | null | undefined): string[] {
  return parseGallery(gallery).map((item) => item.url);
}
