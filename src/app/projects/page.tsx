import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import Link from "next/link";
import { db } from "@/lib/db";
import { PUBLIC_CASE_STUDY_WHERE } from "@/lib/journal/visibility";
import { JournalCover } from "@/components/site/journal-cover";
import { ProjectCard } from "@/components/site/project/project-card";
import type { ProjectRecord } from "@/lib/projects/content";
import { PUBLIC_PROJECT_WHERE } from "@/lib/projects/visibility";
import { Button } from "@/components/ui/button";
import { PublicPage } from "@/components/site/public-chrome";
import { PageHero, PageSectionHeader } from "@/components/site/page-hero";
import { PAGE_IMAGES } from "@/lib/section-images";
import { ArrowUpRight, Sparkles } from "lucide-react";

/** Rendered on every request so the case studies listed here follow the admin console. */
export const dynamic = "force-dynamic";

export const metadata: Metadata = withShareCard({
  title: "Projects & Case Studies",
  description:
    "Projects and case studies across operations, sales, education, AI, CRM and digital transformation.",
}, "/projects");

export default async function ProjectsPage() {
  const [projects, caseStudies] = await Promise.all([
    db.project.findMany({
      where: PUBLIC_PROJECT_WHERE,
      orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
    }),
    db.caseStudy.findMany({
      where: PUBLIC_CASE_STUDY_WHERE,
      orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
      select: { id: true, title: true, slug: true, category: true, outcome: true, featured: true, readTime: true, coverImage: true, coverAlt: true, coverFocus: true, coverCaption: true, coverRatio: true },
    }),
  ]);

  return (
    <PublicPage>
      <section className="container mx-auto max-w-7xl px-4 py-16 sm:py-20">
        <PageHero
          className="mb-12"
          eyebrow={<><Sparkles className="h-4 w-4" /> Projects &amp; Case Studies</>}
          title="Working systems, not just ideas."
          description="Selected projects and case studies across the ecosystem. Every entry respects confidentiality — sensitive details are anonymised or summarised."
          image={PAGE_IMAGES.projectsHero}
        />

        {/* No header picture here: every card below carries the project's own. */}
        <PageSectionHeader className="mb-6" title="Projects" />
        <div className="grid items-stretch gap-6 sm:grid-cols-2 lg:grid-cols-3 mb-16">
          {projects.map((p) => (
            <ProjectCard key={p.id} project={p as ProjectRecord} />
          ))}
        </div>

        <PageSectionHeader
          className="mb-6"
          title="Case Studies"
          image={PAGE_IMAGES.projectsCaseStudies}
        />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {caseStudies.map((c) => (
            <Link
              key={c.id}
              href={`/case-studies/${c.slug}`}
              className="group flex h-full flex-col overflow-hidden rounded-xl border border-ink-200 bg-white shadow-soft transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-ink-300 hover:shadow-card focus-outline dark:border-blue-800/30 dark:bg-ink-900 dark:shadow-none motion-reduce:transition-none motion-reduce:hover:translate-y-0"
            >
              {c.coverImage ? (
                <JournalCover
                  cover={{ url: c.coverImage, alt: c.coverAlt || c.title, focus: c.coverFocus, caption: c.coverCaption, ratio: c.coverRatio }}
                  showCaption={false}
                  className="rounded-none border-0 border-b shadow-none"
                />
              ) : null}
              <div className="flex flex-1 flex-col p-6">
                <span className="mb-3 w-fit rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-eyebrow text-blue-700 dark:border-blue-800/40 dark:bg-blue-900/30 dark:text-blue-300">
                  {c.category.replace(/-/g, " ")}
                </span>
                <h3 className="mb-2 font-display text-[clamp(1.125rem,1.25vw,1.375rem)] font-semibold leading-snug text-ink-900 dark:text-white">
                  {c.title}
                </h3>
                <p className="mb-4 line-clamp-3 text-supporting leading-relaxed text-ink-600 dark:text-blue-200">
                  {c.outcome}
                </p>
                <div className="mt-auto flex items-center justify-between border-t border-ink-100 pt-4 text-label dark:border-blue-800/30">
                  <span className="text-ink-500 dark:text-blue-300">{c.readTime} min read</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-blue-700 dark:text-blue-300">
                    Read the case study
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-16 text-center">
          <Button asChild size="lg">
            <Link href="/contact">Start a project <ArrowUpRight className="h-4 w-4 ml-1" /></Link>
          </Button>
        </div>
      </section>
    </PublicPage>
  );
}
