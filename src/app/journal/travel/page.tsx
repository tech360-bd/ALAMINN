import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import { safeJsonLdStringify } from "@/lib/json-ld";
import { siteUrlPath } from "@/lib/site-url";
import { JournalListing } from "@/components/site/journal-listing";
import { SECTION_META, loadSectionStories } from "@/lib/journal/content";

export const dynamic = "force-dynamic";

export const metadata: Metadata = withShareCard(
  {
    title: "Travel Stories — Journal — Al Aminn",
    description: SECTION_META.travel.description,
    alternates: { canonical: "/journal/travel" },
  },
  "/journal/travel",
);

export default async function JournalTravelPage() {
  const stories = await loadSectionStories("travel");
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: `${SECTION_META.travel.title} — Journal — Al Aminn`,
            description: SECTION_META.travel.description,
            url: siteUrlPath("/journal/travel"),
            isPartOf: { "@type": "WebSite", name: "Alaminn.info" },
          }),
        }}
      />
      <JournalListing
        title={SECTION_META.travel.title}
        description={SECTION_META.travel.description}
        stories={stories}
        emptyMessage={SECTION_META.travel.empty}
      />
    </>
  );
}
