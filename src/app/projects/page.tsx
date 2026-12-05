import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import Link from "next/link";
import { db } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { PublicPage } from "@/components/site/public-chrome";
import {
  BitBox,
  GB_ACTION,
  GB_CARD_SURFACE,
  GB_FOOT,
  GB_META,
  TONE_PILL,
} from "@/components/site/gridbox";
import { cn } from "@/lib/utils";
import { ArrowUpRight, Sparkles } from "lucide-react";

export const metadata: Metadata = withShareCard({
  title: "Projects & Case Studies",
  description:
    "Projects and case studies across operations, sales, education, AI, CRM and digital transformation.",
}, "/projects");

const PILL =
  "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider";

export default async function ProjectsPage() {
  const [projects, caseStudies] = await Promise.all([
    db.project.findMany({
      where: { visibility: "public" },
      orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
      select: { id: true, name: true, slug: true, subtitle: true, category: true, shortDescription: true, status: true, featured: true, technologies: true },
    }),
    db.caseStudy.findMany({
      orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
      select: { id: true, title: true, slug: true, category: true, outcome: true, featured: true, readTime: true },
    }),
  ]);

  return (
    <PublicPage>
      <section className="container mx-auto max-w-7xl px-4 py-16 sm:py-20">
        <div className="max-w-3xl mb-12">
          <span className="inline-flex items-center gap-2 text-sm text-primary font-medium mb-4">
            <Sparkles className="h-4 w-4" /> Projects & Case Studies
          </span>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight mb-4">
            Working systems, not just ideas.
          </h1>
          <p className="text-lg text-muted-foreground">
            Selected projects and case studies across the ecosystem. Every entry respects
            confidentiality — sensitive details are anonymised or summarised.
          </p>
        </div>

        <h2 className="text-2xl font-bold mb-6">Projects</h2>
        <div className="gb-grid grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-16">
          {projects.map((p) => (
            <Link
              key={p.id}
              href={`/projects/${p.slug}`}
              className={cn("gb-card gb-card--5 group p-5", GB_CARD_SURFACE)}
            >
              <div className="gb-head flex items-start justify-between gap-2">
                <span className={cn(PILL, TONE_PILL.solution)}>{p.category}</span>
                {p.featured && <span className={cn(PILL, TONE_PILL.challenge)}>Featured</span>}
              </div>
              <h3 className="mt-3 font-display text-lg font-bold leading-snug text-ink-900">
                {p.name}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-500 dark:text-ink-600">
                {p.subtitle ? p.subtitle : <span aria-hidden="true">&nbsp;</span>}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-ink-600 line-clamp-3">
                {p.shortDescription}
              </p>
              <div className={GB_FOOT}>
                <span className={GB_META}>{p.status}</span>
                <span className={GB_ACTION}>
                  View project
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </Link>
          ))}
        </div>

        <h2 className="text-2xl font-bold mb-6">Case Studies</h2>
        <div className="gb-grid grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {caseStudies.map((c) => (
            <Link
              key={c.id}
              href={`/case-studies/${c.slug}`}
              className={cn("gb-card gb-card--4 group p-5", GB_CARD_SURFACE)}
            >
              <div className="gb-head flex items-start justify-between gap-2">
                <span className={cn(PILL, TONE_PILL.solution)}>{c.category}</span>
                {c.featured && <span className={cn(PILL, TONE_PILL.challenge)}>Featured</span>}
              </div>
              <h3 className="mt-3 font-display text-lg font-bold leading-snug text-ink-900">
                {c.title}
              </h3>
              <BitBox
                tone="outcome"
                label="Outcome"
                className="mt-3"
                valueClassName="line-clamp-3"
              >
                {c.outcome}
              </BitBox>
              <div className={GB_FOOT}>
                <span className={GB_META}>{c.readTime} min read</span>
                <span className={GB_ACTION}>
                  Read case study
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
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
