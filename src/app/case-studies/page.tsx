/**
 * /case-studies
 * --------------------------------------------------------------------
 * Listing page for all CaseStudy rows. Cards link to the detail page
 * at /case-studies/[slug]. Filterable by category and featured status.
 * No fabricated metrics — every card shows evidence status + confidentiality.
 */
import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import Link from "next/link";
import { ArrowRight, Clock, ShieldCheck, Sparkles } from "lucide-react";
import { db } from "@/lib/db";
import { safeJsonLdStringify } from "@/lib/json-ld";
import { PublicPage } from "@/components/site/public-chrome";
import { Badge } from "@/components/ui/badge";
import {
  BitBox,
  GB_ACTION,
  GB_CARD_SURFACE,
  GB_FOOT,
  GB_META,
  TONE_PILL,
  type GridTone,
} from "@/components/site/gridbox";
import { cn } from "@/lib/utils";

export const metadata: Metadata = withShareCard({
  title: "Case Studies — Al Aminn",
  description:
    "Evidence-controlled case studies of operating-system work in education, AI-CRM, sales and partnerships: context, role, system built and outcome.",
  alternates: { canonical: "/case-studies" },
}, "/case-studies");

const CATEGORY_LABEL: Record<string, string> = {
  "education-operations": "Education Operations",
  "ai-crm": "AI & CRM",
  "sales-growth": "Sales & Growth",
  partnerships: "Partnerships",
  operations: "Operations",
  strategy: "Strategy",
};

export default async function CaseStudiesListingPage() {
  const caseStudies = await db.caseStudy
    .findMany({
      orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        slug: true,
        title: true,
        category: true,
        outcome: true,
        evidenceStatus: true,
        confidentiality: true,
        readTime: true,
        featured: true,
      },
    })
    .catch(() => []);

  const featured = caseStudies.filter((c) => c.featured);
  const rest = caseStudies.filter((c) => !c.featured);

  const categories = Array.from(
    new Set(caseStudies.map((c) => c.category)),
  ).sort();

  return (
    <PublicPage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: "Case Studies — Al Aminn",
            url: "https://alaminn.info/case-studies",
            numberOfItems: caseStudies.length,
            isPartOf: { "@type": "WebSite", name: "Alaminn.info" },
          }),
        }}
      />

      <section className="container mx-auto max-w-5xl px-4 py-16 sm:py-20">
        <header className="mb-12 space-y-4">
          <Badge variant="secondary" className="gap-1">
            <ShieldCheck className="h-3 w-3" /> Evidence-controlled
          </Badge>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight">
            Case Studies
          </h1>
          <p className="max-w-2xl text-lg text-muted-foreground">
            Each case study documents the context, challenge, role,
            intervention, the system that was built, and the verified outcome.
            No fabricated metrics — every entry carries an evidence status and a
            confidentiality level.
          </p>
          <div className="flex flex-wrap gap-2 pt-2 text-sm text-muted-foreground">
            <span>Categories:</span>
            {categories.map((c) => (
              <Badge key={c} variant="outline">
                {CATEGORY_LABEL[c] ?? c}
              </Badge>
            ))}
          </div>
        </header>

        {caseStudies.length === 0 ? (
          <div className="rounded-lg border border-dashed p-12 text-center text-muted-foreground">
            No case studies published yet.
          </div>
        ) : (
          <div className="space-y-12">
            {featured.length > 0 && (
              <div className="space-y-4">
                <h2 className="flex items-center gap-2 text-xl font-semibold">
                  <Sparkles className="h-4 w-4 text-primary" /> Featured
                </h2>
                <div className="gb-grid grid gap-4 sm:grid-cols-2">
                  {featured.map((cs) => (
                    <CaseStudyCard key={cs.id} cs={cs} />
                  ))}
                </div>
              </div>
            )}

            {rest.length > 0 && (
              <div className="space-y-4">
                {featured.length > 0 && (
                  <h2 className="text-xl font-semibold">All case studies</h2>
                )}
                <div className="gb-grid grid gap-4 sm:grid-cols-2">
                  {rest.map((cs) => (
                    <CaseStudyCard key={cs.id} cs={cs} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </PublicPage>
  );
}

function CaseStudyCard({
  cs,
}: {
  cs: {
    id: string;
    slug: string;
    title: string;
    category: string;
    outcome: string;
    evidenceStatus: string;
    confidentiality: string;
    readTime: number;
    featured: boolean;
  };
}) {
  const evidenceTone: GridTone =
    cs.evidenceStatus === "verified" ? "outcome" : "challenge";
  return (
    <Link
      href={`/case-studies/${cs.slug}`}
      className={cn(
        "gb-card gb-card--4 group p-5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
        GB_CARD_SURFACE,
      )}
    >
      <div className="gb-head flex flex-wrap items-center gap-2">
        <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-blue-700 dark:border-blue-800/40 dark:bg-blue-950/30 dark:text-blue-300">
          {CATEGORY_LABEL[cs.category] ?? cs.category}
        </span>
        {cs.featured && (
          <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-orange-800 dark:border-orange-800/40 dark:bg-orange-950/30 dark:text-orange-300">
            <Sparkles className="h-3 w-3" /> Featured
          </span>
        )}
        <span
          className={cn(
            "ml-auto inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
            TONE_PILL[evidenceTone],
          )}
          title={`Evidence status: ${cs.evidenceStatus}`}
        >
          <ShieldCheck className="h-3 w-3" />
          {cs.evidenceStatus}
        </span>
      </div>

      <h3 className="mt-3 font-display text-lg font-bold leading-snug text-ink-900">
        {cs.title}
      </h3>

      <BitBox
        tone="outcome"
        label="Verified outcome"
        className="mt-3"
        valueClassName="line-clamp-3"
      >
        {cs.outcome}
      </BitBox>

      <div className={GB_FOOT}>
        <span className={cn("inline-flex items-center gap-1", GB_META)}>
          <Clock className="h-3 w-3" /> {cs.readTime} min read
        </span>
        <span className={GB_META}>{cs.confidentiality}</span>
        <span className={GB_ACTION}>
          Read full case study
          <ArrowRight className="h-3.5 w-3.5" />
        </span>
      </div>
    </Link>
  );
}
