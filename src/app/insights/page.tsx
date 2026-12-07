import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import Link from "next/link";
import { db } from "@/lib/db";
import { PUBLIC_ARTICLE_WHERE } from "@/lib/journal/visibility";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PublicPage } from "@/components/site/public-chrome";
import { PageHero, PageSectionHeader } from "@/components/site/page-hero";
import { PAGE_IMAGES } from "@/lib/section-images";
import { ArrowUpRight, Clock, Newspaper, Library, FileText, Download } from "lucide-react";

export const metadata: Metadata = withShareCard({
  title: "Insights — Operations, Growth & AI Systems",
  description:
    "Articles, resources, professional posts and updates — practical, evidence-aware content on operations, growth, AI and systems.",
}, "/insights");

const ARTICLE_CATEGORIES: Record<string, string> = {
  "executive-leadership": "Executive Leadership",
  "business-operations": "Business Operations",
  "sales-growth": "Sales & Growth",
  "international-education": "International Education",
  "university-partnerships": "University Partnerships",
  "bangladesh-market": "Bangladesh Market",
  "ai-automation": "AI & Automation",
  "crm-technology": "CRM Technology",
  "digital-marketing": "Digital Marketing",
  "personal-branding": "Personal Branding",
  "professional-development": "Professional Development",
};

const RESOURCE_TYPE_ICON: Record<string, typeof FileText> = {
  guide: FileText,
  template: FileText,
  checklist: FileText,
  report: FileText,
  video: FileText,
  download: Download,
};

export const dynamic = "force-dynamic";

export default async function InsightsPage() {
  const [articles, resources] = await Promise.all([
    db.article.findMany({
      where: { ...PUBLIC_ARTICLE_WHERE, journalSection: "" },
      orderBy: [{ featured: "desc" }, { publishedAt: "desc" }],
      select: {
        id: true, title: true, slug: true, summary: true, category: true,
        tags: true, author: true, readingMinutes: true, publishedAt: true, featured: true,
      },
    }),
    db.resource.findMany({
      where: { status: "published" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, title: true, slug: true, description: true, category: true,
        type: true, readTime: true,
      },
    }),
  ]);

  return (
    <PublicPage>
      <section className="container mx-auto max-w-7xl px-4 py-16 sm:py-20">
        <PageHero
          className="mb-12"
          eyebrow={<><Newspaper className="h-4 w-4" /> Insights</>}
          title="Working notes on operations, growth, AI and systems."
          description="A single hub for articles, resources, professional posts and updates. Practical, evidence-aware content on the systems behind sustainable growth."
          image={PAGE_IMAGES.insightsHero}
        />

        {/* Tab-like category filters */}
        <div className="mb-10 flex flex-wrap items-center gap-2 border-b pb-4">
          <a
            href="#articles"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-4 py-2 text-sm font-semibold text-primary"
          >
            <Newspaper className="h-4 w-4" /> Articles ({articles.length})
          </a>
          <a
            href="#resources"
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted"
          >
            <Library className="h-4 w-4" /> Resources ({resources.length})
          </a>
        </div>

        {/* Articles */}
        <div id="articles" className="scroll-mt-24">
          <PageSectionHeader
            className="mb-6"
            title={<span className="flex items-center gap-2"><Newspaper className="h-5 w-5 text-primary" /> Articles</span>}
            image={PAGE_IMAGES.insightsArticles}
          />
          {articles.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-muted-foreground">
                Articles will appear here once published. The content pipeline is evidence-controlled —
                every claim is verifiable.
              </CardContent>
            </Card>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-16">
              {articles.map((a) => (
                <Link
                  key={a.id}
                  href={`/articles/${a.slug}`}
                  className="group flex h-full flex-col rounded-xl border border-ink-200 bg-white p-6 shadow-soft transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-ink-300 hover:shadow-card focus-outline dark:border-blue-800/30 dark:bg-ink-900 dark:shadow-none motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                >
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-eyebrow text-blue-700 dark:border-blue-800/40 dark:bg-blue-900/30 dark:text-blue-300">
                      {ARTICLE_CATEGORIES[a.category] || a.category}
                    </span>
                    {a.featured && (
                      <span className="rounded-full bg-orange-600 px-2.5 py-1 text-eyebrow text-white">Featured</span>
                    )}
                  </div>
                  <h3 className="mb-2 line-clamp-2 font-display text-[clamp(1.125rem,1.25vw,1.375rem)] font-semibold leading-snug text-ink-900 dark:text-white">
                    {a.title}
                  </h3>
                  <p className="mb-4 line-clamp-3 text-supporting leading-relaxed text-ink-600 dark:text-blue-200">
                    {a.summary}
                  </p>
                  <div className="mt-auto flex items-center justify-between border-t border-ink-100 pt-4 text-label text-ink-500 dark:border-blue-800/30 dark:text-blue-300">
                    <span className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {a.readingMinutes} min read
                    </span>
                    <time>{new Date(a.publishedAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</time>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Resources */}
        <div id="resources" className="scroll-mt-24">
          <PageSectionHeader
            className="mb-6"
            title={<span className="flex items-center gap-2"><Library className="h-5 w-5 text-primary" /> Resources</span>}
            image={PAGE_IMAGES.insightsResources}
          />
          {resources.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-muted-foreground">
                Practical resources — checklists, templates and briefs — will appear here.
                Each resource is designed to be immediately actionable.
              </CardContent>
            </Card>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-16">
              {resources.map((r) => {
                const Icon = RESOURCE_TYPE_ICON[r.type] || FileText;
                return (
                  <div
                    key={r.id}
                    className="flex h-full flex-col rounded-xl border border-ink-200 bg-white p-6 shadow-soft dark:border-blue-800/30 dark:bg-ink-900 dark:shadow-none"
                  >
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <span className="rounded-full border border-ink-200 bg-ink-50 px-2.5 py-1 text-eyebrow uppercase text-ink-700 dark:border-blue-800/40 dark:bg-blue-900/30 dark:text-blue-200">
                        {r.type}
                      </span>
                      <Icon className="h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
                    </div>
                    <h3 className="mb-2 line-clamp-2 font-display text-[clamp(1.125rem,1.25vw,1.375rem)] font-semibold leading-snug text-ink-900 dark:text-white">
                      {r.title}
                    </h3>
                    <p className="mb-4 line-clamp-3 text-supporting leading-relaxed text-ink-600 dark:text-blue-200">
                      {r.description}
                    </p>
                    <div className="mt-auto flex items-center gap-1.5 border-t border-ink-100 pt-4 text-label text-ink-500 dark:border-blue-800/30 dark:text-blue-300">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {r.readTime} min read
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* CTA */}
        <div className="mt-16 text-center">
          <Button asChild size="lg">
            <Link href="/work-with-me">Work with me <ArrowUpRight className="h-4 w-4 ml-1" /></Link>
          </Button>
        </div>
      </section>
    </PublicPage>
  );
}
