import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import Link from "next/link";
import { db } from "@/lib/db";
import { PUBLIC_CASE_STUDY_WHERE } from "@/lib/journal/visibility";
import { JournalCover } from "@/components/site/journal-cover";
import { ProjectCard } from "@/components/site/project/project-card";
import type { ProjectRecord } from "@/lib/projects/content";
import { PUBLIC_PROJECT_WHERE } from "@/lib/projects/visibility";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
            <Link key={c.id} href={`/case-studies/${c.slug}`}>
              <Card className="h-full overflow-hidden hover:border-primary/40 transition-colors">
                {c.coverImage ? (
                  <JournalCover
                    cover={{ url: c.coverImage, alt: c.coverAlt || c.title, focus: c.coverFocus, caption: c.coverCaption, ratio: c.coverRatio }}
                    showCaption={false}
                    className="rounded-none border-0 border-b shadow-none"
                  />
                ) : null}
                <CardContent className="p-5">
                  <Badge variant="outline" className="text-[10px] mb-2">{c.category}</Badge>
                  <h3 className="font-bold text-lg mb-2">{c.title}</h3>
                  <p className="text-sm text-muted-foreground line-clamp-3 mb-3">{c.outcome}</p>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{c.readTime} min read</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </div>
                </CardContent>
              </Card>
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
