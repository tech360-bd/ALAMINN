import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import {
  caseLines,
  caseStudySections,
  categoryLabel,
  confidentialityLabel,
  dateRange,
  evidenceLabel,
  evidenceNote,
  heroMobileAlt,
  paragraphs,
  projectHero,
  projectPictures,
  PROJECT_STATUS_NOTE,
  statusLabel,
  technologyList,
  type CaseLine,
  type CaseStudySection,
  type ProjectPictureView,
  type ProjectRecord,
} from "@/lib/projects/content";
import { ProjectStatusBadge, StageTag } from "./project-badges";
import { ProjectPicture } from "./project-picture";

/**
 * A project's page, in the twelve parts every case study on this site
 * follows: hero, overview, problem and objectives, architecture, stack,
 * modules, AI workflows, role, pictures, challenges, outcomes and status,
 * and roadmap.
 *
 * Only the parts the record actually holds are shown. The rest are named
 * once, at the end, as not yet published — the page never fills a gap with
 * invented detail. Every list line may carry a stage tag, so what is
 * implemented, tested, in testing, planned or experimental is always clear.
 */

const BODY = "text-base leading-relaxed text-ink-600 dark:text-ink-300";
const CARD =
  "rounded-2xl border border-ink-200 bg-white p-5 shadow-soft dark:border-blue-800/30 dark:bg-ink-900";
const LABEL =
  "text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-500 dark:text-blue-300";

// ─── Small building blocks ───────────────────────────────────────────────

function CaseSection({
  section,
  children,
}: {
  section: CaseStudySection;
  children: React.ReactNode;
}) {
  return (
    <section id={section.id} className="scroll-mt-24">
      <div className="flex items-baseline gap-3">
        <span className="font-display text-sm font-bold tabular-nums text-orange-600 dark:text-orange-400">
          {section.number}
        </span>
        <h2 className="font-display text-2xl font-extrabold tracking-tight text-ink-950 dark:text-white sm:text-3xl">
          {section.title}
        </h2>
      </div>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

/** Paragraphs, or a list when the text was written as short lines. */
function TextBlock({ value }: { value: string | null | undefined }) {
  const blocks = paragraphs(value);
  if (blocks.length === 0) return null;
  if (blocks.length === 1 && blocks[0].includes("\n")) {
    const lines = caseLines(blocks[0]);
    if (lines.length > 1) return <LineCards lines={lines} />;
  }
  return (
    <div className="space-y-4">
      {blocks.map((text, index) => (
        <p key={index} className={`${BODY} whitespace-pre-line`}>
          {text}
        </p>
      ))}
    </div>
  );
}

/** A list of items as cards: stage tag, title and text. */
function LineCards({ lines, columns = 1 }: { lines: CaseLine[]; columns?: 1 | 2 }) {
  return (
    <ul
      className={
        columns === 2 ? "grid gap-4 sm:grid-cols-2" : "grid gap-3"
      }
    >
      {lines.map((line, index) =>
        line.tag || line.label ? (
          <li key={index} className={CARD}>
            <div className="flex flex-wrap items-center gap-2">
              {line.tag ? <StageTag tag={line.tag} /> : null}
              {line.label ? (
                <h3 className="font-display text-base font-bold text-ink-950 dark:text-white">
                  {line.label}
                </h3>
              ) : null}
            </div>
            <p className={`${BODY} mt-2 text-sm`}>{line.text}</p>
          </li>
        ) : (
          // A plain line is a point in a list, not a card of its own.
          <li key={index} className="flex gap-3">
            <span
              className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500"
              aria-hidden="true"
            />
            <p className={BODY}>{line.text}</p>
          </li>
        ),
      )}
    </ul>
  );
}

/** A list of items as numbered steps. */
function NumberedLines({ lines }: { lines: CaseLine[] }) {
  return (
    <ol className="space-y-3">
      {lines.map((line, index) => (
        <li key={index} className={`${CARD} flex gap-4`}>
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 font-display text-xs font-bold tabular-nums text-blue-700 dark:bg-blue-900/40 dark:text-blue-200"
            aria-hidden="true"
          >
            {String(index + 1).padStart(2, "0")}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {line.tag ? <StageTag tag={line.tag} /> : null}
              {line.label ? (
                <h3 className="font-display text-base font-bold text-ink-950 dark:text-white">
                  {line.label}
                </h3>
              ) : null}
            </div>
            <p className={`${BODY} ${line.tag || line.label ? "mt-1.5" : ""} text-sm`}>
              {line.text}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function PictureGrid({ pictures }: { pictures: ProjectPictureView[] }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {pictures.map((picture, index) => (
        <ProjectPicture key={`${picture.url}-${index}`} picture={picture} />
      ))}
    </div>
  );
}

/** The parts of the case study that have not been written yet. */
function PendingParts({ pending }: { pending: CaseStudySection[] }) {
  if (pending.length === 0) return null;
  return (
    <section
      aria-labelledby="case-study-pending"
      className="rounded-2xl border border-dashed border-ink-200 bg-ink-50/60 p-6 dark:border-blue-800/40 dark:bg-ink-900/50"
    >
      <h2
        id="case-study-pending"
        className="font-display text-lg font-bold text-ink-900 dark:text-white"
      >
        Not published yet
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-ink-500 dark:text-blue-200">
        These parts belong to every case study on this site. They appear here
        once they have been written and approved — nothing is filled in with
        placeholder detail.
      </p>
      <ul className="mt-4 flex flex-wrap gap-2">
        {pending.map((section) => (
          <li
            key={section.id}
            className="inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white px-3 py-1 text-xs text-ink-600 dark:border-blue-800/40 dark:bg-ink-900 dark:text-blue-200"
          >
            <span className="font-display font-bold tabular-nums text-ink-400 dark:text-blue-400">
              {section.number}
            </span>
            {section.title}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ─── Hero ────────────────────────────────────────────────────────────────

function ProjectHero({
  project,
  hero,
}: {
  project: ProjectRecord;
  hero: ProjectPictureView | null;
}) {
  const timeline = dateRange(project.startDate, project.endDate);
  return (
    <header className="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-blue-50/70 via-white to-white dark:border-blue-900/40 dark:from-ink-900 dark:via-ink-950 dark:to-ink-950">
      <div
        className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full opacity-40 blur-3xl"
        aria-hidden="true"
        style={{
          background: "radial-gradient(circle, rgba(11,99,206,0.18), transparent 60%)",
        }}
      />
      <div className="container relative mx-auto max-w-7xl px-4 pt-10 pb-12 sm:pt-14 sm:pb-16">
        <nav aria-label="Breadcrumb" className="text-sm text-ink-500 dark:text-blue-200">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <Link href="/" className="transition-colors hover:text-ink-900 dark:hover:text-white">
                Home
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link
                href="/projects"
                className="transition-colors hover:text-ink-900 dark:hover:text-white"
              >
                Projects
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li className="font-medium text-ink-900 dark:text-white" aria-current="page">
              {project.name}
            </li>
          </ol>
        </nav>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-blue-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
            {categoryLabel(project.category)}
          </span>
          <ProjectStatusBadge status={project.status} />
          {project.featured ? (
            <span className="rounded-full bg-orange-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-orange-700 dark:bg-orange-900/30 dark:text-orange-300">
              Featured
            </span>
          ) : null}
        </div>

        <h1 className="mt-4 max-w-4xl font-display text-4xl font-extrabold tracking-tight text-ink-950 dark:text-white sm:text-5xl lg:text-6xl">
          {project.name}
        </h1>
        {project.subtitle ? (
          <p className="mt-3 max-w-3xl text-xl leading-relaxed text-ink-600 dark:text-blue-200">
            {project.subtitle}
          </p>
        ) : null}
        <p className="mt-5 max-w-3xl text-base leading-relaxed text-ink-600 dark:text-ink-300">
          {project.shortDescription}
        </p>

        <dl className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className={CARD}>
            <dt className={LABEL}>Role</dt>
            <dd className="mt-1.5 text-sm font-medium text-ink-800 dark:text-ink-200">
              {project.approvedRole?.trim() || "Not recorded"}
            </dd>
          </div>
          <div className={CARD}>
            <dt className={LABEL}>Status</dt>
            <dd className="mt-1.5 text-sm font-medium text-ink-800 dark:text-ink-200">
              {statusLabel(project.status)}
            </dd>
            <dd className="mt-0.5 text-xs text-ink-500 dark:text-blue-300">
              {PROJECT_STATUS_NOTE[project.status] ?? ""}
            </dd>
          </div>
          <div className={CARD}>
            <dt className={LABEL}>Timeline</dt>
            <dd className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-ink-800 dark:text-ink-200">
              <Calendar className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
              {timeline ?? "Not recorded"}
            </dd>
          </div>
          <div className={CARD}>
            <dt className={LABEL}>Live address</dt>
            <dd className="mt-1.5 text-sm font-medium text-ink-800 dark:text-ink-200">
              {project.approvedUrl ? (
                <a
                  href={project.approvedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-blue-700 underline-offset-4 hover:underline dark:text-blue-300"
                >
                  Visit the project
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : (
                "No public address"
              )}
            </dd>
          </div>
        </dl>

        {hero ? (
          <ProjectPicture
            picture={hero}
            mobileAlt={heroMobileAlt(project, hero)}
            priority
            className="mt-10"
          />
        ) : null}
      </div>
    </header>
  );
}

// ─── Sidebar ─────────────────────────────────────────────────────────────

function ProjectSidebar({
  project,
  sections,
  pendingCount,
}: {
  project: ProjectRecord;
  sections: CaseStudySection[];
  pendingCount: number;
}) {
  const total = sections.length + pendingCount;
  return (
    <div className="space-y-5">
      <nav aria-label="On this page" className={CARD}>
        <p className={LABEL}>On this page</p>
        <ol className="mt-3 space-y-1.5 text-sm">
          {sections.map((section) => (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                className="flex gap-2.5 rounded-lg px-2 py-1 text-ink-600 transition-colors hover:bg-blue-50 hover:text-blue-700 dark:text-ink-300 dark:hover:bg-blue-900/30 dark:hover:text-blue-200"
              >
                <span className="font-display font-bold tabular-nums text-ink-400 dark:text-blue-400">
                  {section.number}
                </span>
                {section.title}
              </a>
            </li>
          ))}
        </ol>
        <p className="mt-3 border-t border-ink-100 pt-3 text-xs text-ink-500 dark:border-blue-800/30 dark:text-blue-300">
          {sections.length} of {total} parts published
        </p>
      </nav>

      <div className={CARD}>
        <p className={LABEL}>How to read this</p>
        <ul className="mt-3 space-y-2 text-xs leading-relaxed text-ink-600 dark:text-ink-300">
          <li className="flex gap-2">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>
              Evidence: <strong>{evidenceLabel(project.evidenceStatus)}</strong>.{" "}
              {evidenceNote(project.evidenceStatus)}
            </span>
          </li>
          <li className="flex gap-2">
            <UserCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
            <span>
              Confidentiality: <strong>{confidentialityLabel(project.confidentiality)}</strong>.
            </span>
          </li>
          <li className="flex gap-2">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" aria-hidden="true" />
            <span>
              A stage tag on a line says whether it is implemented, tested, in
              testing, planned or experimental.
            </span>
          </li>
        </ul>
      </div>

      <div className={CARD}>
        <p className="font-display text-base font-bold text-ink-950 dark:text-white">
          Building something similar?
        </p>
        <p className="mt-1 text-xs leading-relaxed text-ink-500 dark:text-blue-200">
          Start a conversation about the problem, the system and the outcome
          you need.
        </p>
        <Link
          href="/contact"
          className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-orange-700"
        >
          Discuss a similar project
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        {project.approvedUrl ? (
          <a
            href={project.approvedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50/60 px-4 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-700/40 dark:bg-blue-900/30 dark:text-blue-300"
          >
            Visit the project
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        ) : null}
      </div>
    </div>
  );
}

// ─── The page body ───────────────────────────────────────────────────────

export function ProjectCaseStudy({ project }: { project: ProjectRecord }) {
  const hero = projectHero(project);
  const sections = caseStudySections(project);
  const byId = (id: string) => sections.find((section) => section.id === id)!;
  const available = sections.filter((section) => section.available);
  const pending = sections.filter((section) => !section.available);

  const overviewPictures = projectPictures(project, "overview");
  const architecturePictures = projectPictures(project, "architecture");
  const demoPictures = projectPictures(project, "demo");
  const technologies = technologyList(project.technologies);

  return (
    <article>
      <ProjectHero project={project} hero={hero} />

      <div className="container mx-auto max-w-7xl px-4">
        <div className="mt-12 grid gap-12 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-14">
            {byId("overview").available ? (
              <CaseSection section={byId("overview")}>
                <TextBlock value={project.fullDescription} />
                {overviewPictures.length > 0 ? <PictureGrid pictures={overviewPictures} /> : null}
              </CaseSection>
            ) : null}

            {byId("problem").available ? (
              <CaseSection section={byId("problem")}>
                <div className="grid gap-4 md:grid-cols-2">
                  {project.businessProblem?.trim() ? (
                    <div className={CARD}>
                      <h3 className={LABEL}>The problem</h3>
                      <p className={`${BODY} mt-2 text-sm`}>{project.businessProblem}</p>
                    </div>
                  ) : null}
                  {project.objectives?.trim() ? (
                    <div className={CARD}>
                      <h3 className={LABEL}>Objectives</h3>
                      <p className={`${BODY} mt-2 whitespace-pre-line text-sm`}>
                        {project.objectives}
                      </p>
                    </div>
                  ) : null}
                  {project.solution?.trim() ? (
                    <div className={`${CARD} md:col-span-2`}>
                      <h3 className={LABEL}>The solution</h3>
                      <p className={`${BODY} mt-2 text-sm`}>{project.solution}</p>
                    </div>
                  ) : null}
                </div>
              </CaseSection>
            ) : null}

            {byId("architecture").available ? (
              <CaseSection section={byId("architecture")}>
                <TextBlock value={project.architecture} />
                {architecturePictures.length > 0 ? (
                  <PictureGrid pictures={architecturePictures} />
                ) : null}
              </CaseSection>
            ) : null}

            {byId("stack").available ? (
              <CaseSection section={byId("stack")}>
                <ul className="flex flex-wrap gap-2" aria-label="Technologies">
                  {technologies.map((item) => (
                    <li
                      key={item}
                      className="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm font-medium text-ink-700 shadow-soft dark:border-blue-800/30 dark:bg-ink-900 dark:text-blue-200"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </CaseSection>
            ) : null}

            {byId("modules").available ? (
              <CaseSection section={byId("modules")}>
                <LineCards lines={caseLines(project.modules)} columns={2} />
              </CaseSection>
            ) : null}

            {byId("workflows").available ? (
              <CaseSection section={byId("workflows")}>
                <NumberedLines lines={caseLines(project.workflows)} />
              </CaseSection>
            ) : null}

            {byId("role").available ? (
              <CaseSection section={byId("role")}>
                {project.approvedRole?.trim() ? (
                  <p className="font-display text-xl font-bold leading-snug text-ink-950 dark:text-white">
                    {project.approvedRole}
                  </p>
                ) : null}
                {project.responsibilities?.trim() ? (
                  <LineCards lines={caseLines(project.responsibilities)} />
                ) : null}
              </CaseSection>
            ) : null}

            {byId("pictures").available ? (
              <CaseSection section={byId("pictures")}>
                <PictureGrid pictures={demoPictures} />
              </CaseSection>
            ) : null}

            {byId("challenges").available ? (
              <CaseSection section={byId("challenges")}>
                <LineCards lines={caseLines(project.challenges)} />
              </CaseSection>
            ) : null}

            <CaseSection section={byId("outcomes")}>
              {project.outcomes?.trim() ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 dark:border-emerald-700/40 dark:bg-emerald-900/20">
                  <p className={LABEL}>Outcomes</p>
                  <p className={`${BODY} mt-2 whitespace-pre-line text-ink-800 dark:text-ink-100`}>
                    {project.outcomes}
                  </p>
                </div>
              ) : (
                <p className={BODY}>
                  No outcome statement has been published for this project yet.
                </p>
              )}
              {project.outputs?.trim() ? (
                <div>
                  <h3 className={LABEL}>What it produces</h3>
                  <div className="mt-3">
                    <LineCards lines={caseLines(project.outputs)} columns={2} />
                  </div>
                </div>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className={CARD}>
                  <p className={LABEL}>Current status</p>
                  <p className="mt-2 font-display text-lg font-bold text-ink-950 dark:text-white">
                    {statusLabel(project.status)}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-500 dark:text-blue-300">
                    {PROJECT_STATUS_NOTE[project.status] ?? ""}
                  </p>
                </div>
                <div className={CARD}>
                  <p className={LABEL}>Evidence</p>
                  <p className="mt-2 font-display text-lg font-bold text-ink-950 dark:text-white">
                    {evidenceLabel(project.evidenceStatus)}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-500 dark:text-blue-300">
                    {evidenceNote(project.evidenceStatus)}
                  </p>
                </div>
                <div className={CARD}>
                  <p className={LABEL}>Confidentiality</p>
                  <p className="mt-2 font-display text-lg font-bold text-ink-950 dark:text-white">
                    {confidentialityLabel(project.confidentiality)}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-500 dark:text-blue-300">
                    How much of the work may be shown publicly.
                  </p>
                </div>
              </div>
            </CaseSection>

            {byId("roadmap").available ? (
              <CaseSection section={byId("roadmap")}>
                <LineCards lines={caseLines(project.roadmap)} />
              </CaseSection>
            ) : null}

            <PendingParts pending={pending} />

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-ink-100 pt-8 dark:border-blue-800/30">
              <Link
                href="/projects"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-600 transition-colors hover:text-ink-950 dark:text-blue-200 dark:hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                All projects
              </Link>
              <Link
                href="/contact"
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-orange-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-orange-700"
              >
                Discuss a similar project
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <ProjectSidebar
              project={project}
              sections={available}
              pendingCount={pending.length}
            />
          </aside>
        </div>
      </div>
    </article>
  );
}
