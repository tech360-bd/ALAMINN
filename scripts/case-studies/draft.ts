/**
 * Review workflow for project case studies.
 * -----------------------------------------
 * A draft is a JSON file under `docs/case-studies/` that holds the text and
 * pictures of one project's case study. The owner edits a draft, applies it
 * to the local review database, reads the page, and publishes from the
 * projects console when the content is approved.
 *
 *   npx tsx scripts/case-studies/draft.ts status
 *   npx tsx scripts/case-studies/draft.ts export tech360 [--force]
 *   npx tsx scripts/case-studies/draft.ts apply docs/case-studies/tech360.json [--confirm]
 *
 * Rules this script keeps:
 *
 *   - It writes content only. Status, visibility, featured, evidence,
 *     confidentiality, dates, the slug and the approved address stay in the
 *     console, so a draft can never publish a project.
 *   - It writes through `parseProjectUpdate`, the same validation the console
 *     uses, and only the keys the file names.
 *   - It refuses a database that is not on this machine unless
 *     `--allow-remote` is given.
 *   - `apply` changes nothing without `--confirm`.
 *
 * See docs/case-studies/README.md for what each part needs.
 */
import { resolve } from "node:path";
import { db } from "@/lib/db";
import { cleanSlug } from "@/lib/journal/fields";
import { parseProjectUpdate } from "@/lib/projects/admin";
import { parseProjectGallery } from "@/lib/projects/fields";
import {
  FileExistsError,
  isMissingFileError,
  readTextFile,
  replaceFile,
  writeNewFile,
} from "./draft-file";

const DRAFT_DIR = "docs/case-studies";

/** Text parts of a case study, in the order the page reads them. */
const TEXT_PARTS = [
  "fullDescription",
  "objectives",
  "businessProblem",
  "solution",
  "architecture",
  "technologies",
  "modules",
  "workflows",
  "approvedRole",
  "responsibilities",
  "challenges",
  "outputs",
  "outcomes",
  "roadmap",
] as const;

/** Picture columns, in the order the console shows them. */
const PICTURE_PARTS = [
  "coverMedia",
  "coverAlt",
  "coverFocus",
  "coverCaption",
  "coverRatio",
  "heroImage",
  "heroAlt",
  "heroFocus",
  "heroCaption",
  "heroRatio",
  "heroMobileImage",
  "heroMobileAlt",
] as const;

/** Everything a draft may write. */
const CONTENT_FIELDS = [...TEXT_PARTS, ...PICTURE_PARTS, "galleryItems"] as const;

const PUBLISHING_FIELDS = [
  "name",
  "slug",
  "category",
  "status",
  "visibility",
  "featured",
  "evidenceStatus",
  "confidentiality",
  "approvedUrl",
  "startDate",
  "endDate",
] as const;

type ProjectRow = Record<string, unknown> & { slug: string; name: string };

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Where the script would write, and whether that is this machine. */
function databaseTarget(): { label: string; local: boolean } {
  const url = process.env.DATABASE_URL ?? "";
  if (!url) return { label: "DATABASE_URL is not set", local: false };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { label: "DATABASE_URL is not a URL", local: false };
  }
  if (parsed.protocol === "file:") {
    return { label: `SQLite file ${decodeURIComponent(parsed.pathname)}`, local: true };
  }
  const host = parsed.hostname.toLowerCase();
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "";
  return { label: `${parsed.protocol}//${host}${parsed.pathname}`, local };
}

function requireLocalDatabase(allowRemote: boolean): void {
  const target = databaseTarget();
  console.log(`Database: ${target.label}`);
  if (!target.local && !allowRemote) {
    fail("This database is not on this machine. Pass --allow-remote only if you are certain.");
  }
}

const written = (value: unknown): boolean => typeof value === "string" && value.trim().length > 0;

function describe(value: unknown): string {
  if (value === null || value === undefined || value === "") return "empty";
  if (Array.isArray(value)) return `${value.length} picture${value.length === 1 ? "" : "s"}`;
  if (typeof value === "string") {
    const text = value.replace(/\s+/g, " ").trim();
    return text.length > 60 ? `${text.slice(0, 57)}…` : text;
  }
  return String(value);
}

async function status(): Promise<void> {
  const projects = (await db.project.findMany({ orderBy: { createdAt: "asc" } })) as ProjectRow[];
  for (const project of projects) {
    const gallery = parseProjectGallery(project.galleryItems as string | null);
    const parts = TEXT_PARTS.filter((part) => written(project[part]));
    const missing = TEXT_PARTS.filter((part) => !written(project[part]));
    console.log(`\n${project.slug} — ${project.name} [${String(project.status)}, ${String(project.visibility)}]`);
    console.log(`  written: ${parts.join(", ") || "none"}`);
    console.log(`  empty:   ${missing.join(", ") || "none"}`);
    console.log(`  pictures: cover ${written(project.coverMedia) ? "yes" : "no"}, hero ${written(project.heroImage) ? "yes" : "no"}, gallery ${gallery.length}`);
  }
}

async function exportDraft(slug: string, force: boolean): Promise<void> {
  const project = (await db.project.findUnique({ where: { slug } })) as ProjectRow | null;
  if (!project) fail(`No project has the slug "${slug}".`);

  // The file name is built from the slug, so the slug has to be a slug.
  if (cleanSlug(slug) !== slug) fail(`"${slug}" is not a valid project slug.`);
  const file = resolve(DRAFT_DIR, `${slug}.json`);

  const draft: Record<string, unknown> = {
    _note:
      `Draft for ${project.name}, exported from the database on ${new Date().toISOString().slice(0, 10)}. ` +
      "Fill in only what you can support and leave the rest empty: an empty part is shown as " +
      '"Not published yet". See docs/case-studies/README.md. Apply with: npx tsx ' +
      `scripts/case-studies/draft.ts apply ${DRAFT_DIR}/${slug}.json --confirm`,
    slug,
  };
  for (const part of TEXT_PARTS) draft[part] = written(project[part]) ? project[part] : "";
  for (const part of PICTURE_PARTS) draft[part] = written(project[part]) ? project[part] : "";
  draft.galleryItems = parseProjectGallery(project.galleryItems as string | null);

  const text = `${JSON.stringify(draft, null, 2)}\n`;
  try {
    // Without --force the file is created exclusively, so nothing that
    // appears at this path in the meantime is replaced. With --force the
    // content is swapped in one step, never half-written.
    if (force) await replaceFile(file, text);
    else await writeNewFile(file, text);
  } catch (error) {
    if (error instanceof FileExistsError) {
      fail(`${DRAFT_DIR}/${slug}.json already exists. Pass --force to replace it with the database's current content.`);
    }
    throw error;
  }
  console.log(`Wrote ${DRAFT_DIR}/${slug}.json`);
}

async function applyDraft(file: string, confirm: boolean, allowRemote: boolean): Promise<void> {
  const path = resolve(file);

  let text: string;
  try {
    text = await readTextFile(path);
  } catch (error) {
    if (isMissingFileError(error)) fail(`${file} does not exist.`);
    throw error;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    fail(`${file} is not valid JSON.`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(`${file} must hold one JSON object.`);
  const draft = raw as Record<string, unknown>;

  const slug = draft.slug;
  if (typeof slug !== "string" || !slug.trim()) fail(`${file} needs a "slug" string.`);

  const refused = PUBLISHING_FIELDS.filter((field) => field in draft && field !== "slug");
  if (refused.length) {
    fail(`A draft cannot change ${refused.join(", ")}. Change those in the projects console.`);
  }

  const fields: Record<string, unknown> = {};
  for (const field of CONTENT_FIELDS) if (field in draft) fields[field] = draft[field];
  if (!Object.keys(fields).length) fail(`${file} names no content field.`);

  const parsed = parseProjectUpdate(fields);
  if (!parsed.ok) fail(`${parsed.error} (${parsed.fields.join(", ")})`);

  requireLocalDatabase(allowRemote);

  const project = (await db.project.findUnique({ where: { slug } })) as ProjectRow | null;
  if (!project) fail(`No project has the slug "${slug}".`);

  let changes = 0;
  console.log(`\n${slug} — ${project.name}`);
  for (const field of CONTENT_FIELDS) {
    if (!(field in parsed.data)) continue;
    // A gallery is stored as a JSON string; compare the pictures, not the text.
    const before =
      field === "galleryItems"
        ? parseProjectGallery(project.galleryItems as string | null)
        : project[field];
    const next =
      field === "galleryItems"
        ? parseProjectGallery(parsed.data[field] as string)
        : parsed.data[field];
    const same = JSON.stringify(before ?? null) === JSON.stringify(next ?? null);
    if (!same) changes++;
    console.log(`  ${same ? "same    " : "changes "} ${field.padEnd(18)} ${describe(before)}  →  ${describe(next)}`);
  }

  if (!confirm) {
    console.log(`\n${changes} field${changes === 1 ? "" : "s"} would change. Nothing was written. Add --confirm to write.`);
    return;
  }
  await db.project.update({ where: { slug }, data: parsed.data });
  console.log(`\nWrote ${changes} field${changes === 1 ? "" : "s"} to ${slug}.`);
}

async function main(): Promise<void> {
  const [command, argument, ...flags] = process.argv.slice(2);
  const has = (flag: string) => flags.includes(flag);

  if (command === "status") {
    requireLocalDatabase(has("--allow-remote"));
    await status();
  } else if (command === "export") {
    if (!argument) fail("Usage: draft.ts export <slug> [--force]");
    requireLocalDatabase(has("--allow-remote"));
    await exportDraft(argument, has("--force"));
  } else if (command === "apply") {
    if (!argument) fail("Usage: draft.ts apply <file> [--confirm] [--allow-remote]");
    await applyDraft(argument, has("--confirm"), has("--allow-remote"));
  } else {
    fail(
      [
        "Usage:",
        "  draft.ts status",
        "  draft.ts export <slug> [--force]",
        "  draft.ts apply <file> [--confirm] [--allow-remote]",
      ].join("\n"),
    );
  }
  await db.$disconnect();
}

main().catch(async (error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  await db.$disconnect().catch(() => {});
  process.exit(1);
});
