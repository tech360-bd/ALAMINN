/**
 * How a project case study is read and presented.
 * ------------------------------------------------
 * The database stores plain text. This file turns that text into the parts
 * of a case study — paragraphs, labelled lines, a technology list, the
 * pictures and their frames — and says which parts have been written, so a
 * page never shows an empty heading and never invents content.
 *
 * A line may start with a status tag so one list can hold things that are
 * at different stages:
 *
 *   [implemented] Public site — homepage, projects, case studies
 *   [tested]      Media privacy — public and private upload folders
 *   [planned]     ALO Labs connection — approved workflows on request
 *
 * A line may also start with a short label followed by ` — ` or `: `; the
 * label becomes the card title.
 */
import { normalizeCoverRatio, type CoverRatio } from "@/lib/journal/visibility";
import { PROJECT_IMAGES } from "@/lib/project-images";
import { parseProjectGallery, type ProjectGalleryPlacement } from "./fields";

export interface ProjectRecord {
  slug: string;
  name: string;
  featured: boolean;
  subtitle: string | null;
  category: string;
  shortDescription: string;
  fullDescription: string;
  businessProblem: string | null;
  approvedRole: string | null;
  responsibilities: string | null;
  solution: string | null;
  architecture: string | null;
  technologies: string | null;
  workflows: string | null;
  outputs: string | null;
  outcomes: string | null;
  evidenceStatus: string;
  confidentiality: string;
  status: string;
  approvedUrl: string | null;
  logo: string | null;
  coverMedia: string | null;
  objectives: string | null;
  modules: string | null;
  challenges: string | null;
  roadmap: string | null;
  coverAlt: string | null;
  coverFocus: string | null;
  coverCaption: string | null;
  coverRatio: string | null;
  heroImage: string | null;
  heroAlt: string | null;
  heroFocus: string | null;
  heroCaption: string | null;
  heroRatio: string | null;
  heroMobileImage: string | null;
  heroMobileAlt: string | null;
  galleryItems: string | null;
  startDate: Date | null;
  endDate: Date | null;
}

// ─── Labels ──────────────────────────────────────────────────────────────

export const PROJECT_STATUS_LABEL: Record<string, string> = {
  planned: "Planned",
  "in-testing": "In testing",
  connected: "Connected",
  active: "Active",
  "on-hold": "On hold",
};

/** What each status means, in the owner's own words for the projects console. */
export const PROJECT_STATUS_NOTE: Record<string, string> = {
  planned: "Designed and described; not built yet.",
  "in-testing": "Built and being tested; not in daily use.",
  connected: "Live and connected to the wider ecosystem.",
  active: "Operating now.",
  "on-hold": "Paused.",
};

export const PROJECT_EVIDENCE_LABEL: Record<string, string> = {
  unverified: "Unverified",
  "evidence-uploaded": "Evidence uploaded",
  "under-review": "Under review",
  verified: "Verified",
  expired: "Expired",
  rejected: "Rejected",
  archived: "Archived",
};

export const PROJECT_EVIDENCE_NOTE: Record<string, string> = {
  unverified: "No supporting evidence has been reviewed for this project yet.",
  "evidence-uploaded": "Evidence has been uploaded and is waiting for review.",
  "under-review": "The evidence is being reviewed.",
  verified: "The outcomes have been checked against supporting evidence.",
  expired: "The evidence is out of date and needs to be renewed.",
  rejected: "The evidence did not support the stated outcomes.",
  archived: "The evidence record has been archived.",
};

export const PROJECT_CONFIDENTIALITY_LABEL: Record<string, string> = {
  public: "Public",
  "partially-anonymized": "Partly anonymised",
  "fully-anonymized": "Fully anonymised",
  "summary-only": "Summary only",
  private: "Private",
};

export function statusLabel(status: string): string {
  return PROJECT_STATUS_LABEL[status] ?? status;
}

export function evidenceLabel(status: string): string {
  return PROJECT_EVIDENCE_LABEL[status] ?? status;
}

export function evidenceNote(status: string): string {
  return PROJECT_EVIDENCE_NOTE[status] ?? "";
}

export function confidentialityLabel(value: string): string {
  return PROJECT_CONFIDENTIALITY_LABEL[value] ?? value;
}

export function categoryLabel(category: string): string {
  return category.replace(/-/g, " ");
}

/**
 * "2024 — present", "2023 — 2025", "Until 2025", or null when no date is
 * recorded.
 */
export function dateRange(
  start: Date | null,
  end: Date | null,
): string | null {
  if (!start && !end) return null;
  const from = start ? String(start.getUTCFullYear()) : null;
  const to = end ? String(end.getUTCFullYear()) : null;
  if (from && to) return from === to ? from : `${from} — ${to}`;
  if (from) return `${from} — present`;
  return `Until ${to}`;
}

// ─── Text ────────────────────────────────────────────────────────────────

/** Paragraphs of a text, split on blank lines. */
export function paragraphs(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export type LineTag =
  | "implemented"
  | "tested"
  | "in-testing"
  | "planned"
  | "experimental";

export const LINE_TAG_LABEL: Record<LineTag, string> = {
  implemented: "Implemented",
  tested: "Tested",
  "in-testing": "In testing",
  planned: "Planned",
  experimental: "Experimental",
};

export interface CaseLine {
  tag: LineTag | null;
  label: string | null;
  text: string;
}

const TAG_RE = /^\[(implemented|tested|in-testing|planned|experimental)\]\s*(.+)$/i;
const LABEL_RE = /^(.{2,60}?)\s*(?:—|–|-|:)\s+(.+)$/;

/**
 * The lines of a list field. A leading `[tag]` marks the stage of the
 * item; a short label before ` — ` or `: ` becomes the item's title.
 */
export function caseLines(value: string | null | undefined): CaseLine[] {
  if (!value) return [];
  const lines: CaseLine[] = [];
  for (const raw of value.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, "").trim();
    if (!line) continue;
    let tag: LineTag | null = null;
    let text = line;
    const tagged = TAG_RE.exec(line);
    if (tagged) {
      tag = tagged[1].toLowerCase() as LineTag;
      text = tagged[2].trim();
    }
    let label: string | null = null;
    const labelled = LABEL_RE.exec(text);
    if (labelled) {
      label = labelled[1].trim();
      text = labelled[2].trim();
    }
    lines.push({ tag, label, text });
  }
  return lines;
}

/** Comma-separated technologies, without empties or duplicates. */
export function technologyList(value: string | null | undefined): string[] {
  if (!value) return [];
  const seen = new Set<string>();
  const items: string[] = [];
  for (const raw of value.split(",")) {
    const item = raw.trim();
    if (!item || seen.has(item.toLowerCase())) continue;
    seen.add(item.toLowerCase());
    items.push(item);
  }
  return items;
}

// ─── Pictures ────────────────────────────────────────────────────────────

export interface ProjectPictureView {
  url: string;
  alt: string;
  focus: string | null;
  caption: string | null;
  credit: string | null;
  mobileUrl: string | null;
  ratio: CoverRatio;
}

function pictureAddress(value: string | null | undefined): string | null {
  const url = value?.trim();
  if (!url) return null;
  return url.startsWith("/") && !url.startsWith("//") ? url : url.startsWith("https://") ? url : null;
}

/**
 * The picture for a project's card and list entry.
 *
 * The record's own cover wins; its description, focal point, caption and
 * frame fall back to the defaults in `src/lib/project-images.ts` for that
 * project, so a picture uploaded without those details is still shown well.
 */
export function projectCover(project: ProjectRecord): ProjectPictureView | null {
  const fallback = PROJECT_IMAGES[project.slug]?.cover;
  const url = pictureAddress(project.coverMedia) ?? pictureAddress(fallback?.src);
  if (!url) return null;
  return {
    url,
    alt: project.coverAlt?.trim() || fallback?.alt || project.name,
    focus: project.coverFocus ?? fallback?.focus ?? "50% 50%",
    caption: project.coverCaption ?? fallback?.caption ?? null,
    credit: fallback?.credit ?? null,
    mobileUrl: null,
    ratio: normalizeCoverRatio(project.coverRatio ?? fallback?.ratio),
  };
}

/**
 * The picture at the top of a project's own page: its hero when it has
 * one, otherwise its cover. A separate phone composition is used when the
 * record names one.
 */
export function projectHero(project: ProjectRecord): ProjectPictureView | null {
  const fallback = PROJECT_IMAGES[project.slug]?.hero;
  const cover = projectCover(project);
  const url = pictureAddress(project.heroImage) ?? pictureAddress(fallback?.src) ?? cover?.url ?? null;
  if (!url) return null;
  return {
    url,
    alt:
      project.heroAlt?.trim() ||
      fallback?.alt ||
      (project.heroImage ? project.name : cover?.alt || project.name),
    focus: project.heroFocus ?? fallback?.focus ?? cover?.focus ?? "50% 50%",
    caption: project.heroCaption ?? fallback?.caption ?? (project.heroImage ? null : cover?.caption ?? null),
    credit: fallback?.credit ?? null,
    mobileUrl: pictureAddress(project.heroMobileImage),
    ratio: normalizeCoverRatio(project.heroRatio ?? fallback?.ratio ?? cover?.ratio),
  };
}

/** Alt text for the phone composition: its own, else the main picture's. */
export function heroMobileAlt(project: ProjectRecord, hero: ProjectPictureView): string {
  return project.heroMobileAlt?.trim() || hero.alt;
}

/** The project's own pictures for one placement, in the stored order. */
export function projectPictures(
  project: ProjectRecord,
  ...placements: ProjectGalleryPlacement[]
): ProjectPictureView[] {
  return parseProjectGallery(project.galleryItems)
    .filter((item) => placements.includes(item.placement))
    .map((item) => ({
      url: item.url,
      alt: item.alt || `${project.name} — picture`,
      focus: item.focus ?? "50% 50%",
      caption: item.caption,
      credit: item.credit,
      mobileUrl: item.mobileUrl,
      ratio: "16:10" as CoverRatio,
    }));
}

// ─── Sections ────────────────────────────────────────────────────────────

export interface CaseStudySection {
  id: string;
  number: string;
  title: string;
  /** False when nothing has been written for this part yet. */
  available: boolean;
}

/**
 * The parts of a project's case study, in reading order. The hero is the
 * first part and is not listed here. `available` says whether the record
 * holds anything for the part; the page shows the written parts and names
 * the rest as not yet published.
 */
export function caseStudySections(project: ProjectRecord): CaseStudySection[] {
  const hasText = (value: string | null | undefined) => Boolean(value?.trim());
  const parts: Array<{ id: string; title: string; available: boolean }> = [
    { id: "overview", title: "Overview", available: hasText(project.fullDescription) },
    {
      id: "problem",
      title: "Problem, objectives and solution",
      available:
        hasText(project.businessProblem) || hasText(project.objectives) || hasText(project.solution),
    },
    {
      id: "architecture",
      title: "Architecture and system design",
      available:
        hasText(project.architecture) || projectPictures(project, "architecture").length > 0,
    },
    { id: "stack", title: "Technology stack", available: technologyList(project.technologies).length > 0 },
    { id: "modules", title: "Modules and features", available: caseLines(project.modules).length > 0 },
    {
      id: "workflows",
      title: "AI integrations and workflows",
      available: caseLines(project.workflows).length > 0,
    },
    {
      id: "role",
      title: "Role and contribution",
      available: hasText(project.approvedRole) || hasText(project.responsibilities),
    },
    {
      id: "pictures",
      title: "Screenshots and demos",
      available: projectPictures(project, "demo").length > 0,
    },
    { id: "challenges", title: "Challenges and solutions", available: caseLines(project.challenges).length > 0 },
    {
      id: "outcomes",
      title: "Outcomes and current status",
      // The status and evidence panel is always there, so this part always shows.
      available: true,
    },
    { id: "roadmap", title: "Roadmap", available: caseLines(project.roadmap).length > 0 },
  ];
  return parts.map((part, index) => ({
    ...part,
    number: String(index + 1).padStart(2, "0"),
  }));
}
