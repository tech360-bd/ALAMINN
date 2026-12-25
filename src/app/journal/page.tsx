/**
 * /journal — the Journal hub.
 *
 * A personal journal and digital magazine that brings together the
 * sections of the site that already exist: Life Moments, Travel Stories,
 * Family Stories, Social Stories and Research (journal stories), Articles
 * and Case Studies. Only published, public records are listed; an empty
 * database shows an empty journal.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { withShareCard } from "@/lib/seo/page-metadata";
import { safeJsonLdStringify } from "@/lib/json-ld";
import { siteUrlPath } from "@/lib/site-url";
import { PublicPage } from "@/components/site/public-chrome";
import { PageHero } from "@/components/site/page-hero";
import { JournalNav } from "@/components/site/journal-nav";
import { JournalSectionBlock } from "@/components/site/journal-listing";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PAGE_IMAGES } from "@/lib/section-images";
import {
  FAMILY_SECTION_META,
  SECTION_META,
  loadFamilyStories,
  loadPublicArticles,
  loadPublicCaseStudies,
  loadSectionStories,
} from "@/lib/journal/content";

export const dynamic = "force-dynamic";

export const metadata: Metadata = withShareCard(
  {
    title: "Journal — Al Aminn",
    description:
      "A personal journal and digital magazine: life moments, travel stories, family stories, social stories, research, articles and case studies.",
    alternates: { canonical: "/journal" },
  },
  "/journal",
);

export default async function JournalHubPage() {
  const [life, travel, social, research, family, articles, caseStudies] = await Promise.all([
    loadSectionStories("life", 6),
    loadSectionStories("travel", 6),
    loadSectionStories("social", 6),
    loadSectionStories("research", 6),
    loadFamilyStories(6),
    loadPublicArticles(6),
    loadPublicCaseStudies(6),
  ]);

  const storyCount =
    life.length + travel.length + social.length + research.length + family.length;

  return (
    <PublicPage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: "Journal — Al Aminn",
            url: siteUrlPath("/journal"),
            isPartOf: { "@type": "WebSite", name: "Alaminn.info" },
          }),
        }}
      />

      <section className="container mx-auto max-w-7xl px-4 py-16 sm:py-20">
        <PageHero
          className="mb-10"
          eyebrow={
            <>
              <BookOpen className="h-4 w-4" /> Journal
            </>
          }
          title="A personal journal and a digital magazine."
          description="Life moments, travel stories, family stories, posts curated from social accounts, research notes, articles and case studies — in one place."
          image={PAGE_IMAGES.journalHero}
        />

        <JournalNav />

        {storyCount === 0 && (
          <Card className="mt-10">
            <CardContent className="p-10 text-center text-muted-foreground">
              No journal stories have been published yet. Articles and case studies are below.
            </CardContent>
          </Card>
        )}

        <JournalSectionBlock title={SECTION_META.life.title} href="/journal/life" stories={life} />
        <JournalSectionBlock title={SECTION_META.travel.title} href="/journal/travel" stories={travel} />
        <JournalSectionBlock
          title={FAMILY_SECTION_META.title}
          href="/journal/family"
          stories={family}
        />
        <JournalSectionBlock title={SECTION_META.social.title} href="/journal/social" stories={social} />
        <JournalSectionBlock title={SECTION_META.research.title} href="/journal/research" stories={research} />
        <JournalSectionBlock
          title="Articles"
          href="/insights"
          stories={articles}
          viewAllLabel="All articles"
        />
        <JournalSectionBlock
          title="Case Studies"
          href="/case-studies"
          stories={caseStudies}
          viewAllLabel="All case studies"
        />

        <div className="mt-14 flex flex-wrap gap-3">
          <Button asChild variant="outline">
            <Link href="/insights">Read the articles</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/case-studies">Read the case studies</Link>
          </Button>
        </div>
      </section>
    </PublicPage>
  );
}
