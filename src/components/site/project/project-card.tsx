import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import {
  categoryLabel,
  projectCover,
  technologyList,
  type ProjectRecord,
} from "@/lib/projects/content";
import { ProjectStatusBadge } from "./project-badges";
import { ProjectPicture } from "./project-picture";

/**
 * A project as a card: its picture, what it is, where it stands and a link
 * to the full case study. Used on the projects page and anywhere else a
 * project is listed.
 */
export function ProjectCard({ project }: { project: ProjectRecord }) {
  const cover = projectCover(project);
  const technologies = technologyList(project.technologies).slice(0, 4);
  const initials = project.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <Link
      href={`/projects/${project.slug}`}
      className="group block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
    >
      <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-soft transition-all duration-300 group-hover:-translate-y-1 group-hover:border-blue-300 group-hover:shadow-lg dark:border-blue-800/30 dark:bg-ink-900 dark:group-hover:border-blue-600">
        {cover ? (
          <ProjectPicture
            picture={cover}
            showCaption={false}
            className="rounded-none border-0 shadow-none"
          />
        ) : (
          <div
            className="flex aspect-[16/10] w-full items-center justify-center bg-gradient-to-br from-ink-900 via-blue-950 to-ink-900"
            aria-hidden="true"
          >
            <span className="font-display text-4xl font-extrabold tracking-tight text-blue-200/80">
              {initials}
            </span>
          </div>
        )}

        <div className="flex flex-1 flex-col p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
              {categoryLabel(project.category)}
            </span>
            <ProjectStatusBadge status={project.status} />
          </div>

          <h3 className="mt-3 font-display text-xl font-bold leading-snug text-ink-950 transition-colors group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-300">
            {project.name}
          </h3>
          {project.subtitle ? (
            <p className="mt-1 text-xs font-medium text-ink-500 dark:text-blue-200">
              {project.subtitle}
            </p>
          ) : null}
          <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-ink-600 dark:text-ink-300">
            {project.shortDescription}
          </p>

          {technologies.length > 0 ? (
            <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="Technologies">
              {technologies.map((item) => (
                <li
                  key={item}
                  className="rounded-md border border-ink-100 bg-ink-50 px-2 py-0.5 text-[11px] text-ink-600 dark:border-blue-800/30 dark:bg-ink-800 dark:text-blue-200"
                >
                  {item}
                </li>
              ))}
            </ul>
          ) : null}

          <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-xs font-semibold text-orange-700 dark:text-orange-300">
            Read the case study
            <ArrowUpRight
              className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
              aria-hidden="true"
            />
          </span>
        </div>
      </article>
    </Link>
  );
}
