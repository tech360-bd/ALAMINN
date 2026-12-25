import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import { safeJsonLdStringify } from "@/lib/json-ld";
import { siteUrlPath } from "@/lib/site-url";
import { JournalListing } from "@/components/site/journal-listing";
import { SECTION_META, loadSectionStories } from "@/lib/journal/content";

export const dynamic = "force-dynamic";

export const metadata: Metadata = withShareCard(
  {
    title: "Life Moments — Journal — Al Aminn",
    description: SECTION_META.life.description,
    alternates: { canonical: "/journal/life" },
  },
  "/journal/life",
);

export default async function JournalLifePage() {
  const stories = await loadSectionStories("life");
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: `${SECTION_META.life.title} — Journal — Al Aminn`,
            description: SECTION_META.life.description,
            url: siteUrlPath("/journal/life"),
            isPartOf: { "@type": "WebSite", name: "Alaminn.info" },
          }),
        }}
      />
      <JournalListing
        title={SECTION_META.life.title}
        description={SECTION_META.life.description}
        stories={stories}
        emptyMessage={SECTION_META.life.empty}
      />
    </>
  );
}
