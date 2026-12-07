/**
 * /journal/family — Family Stories.
 *
 * The records are the existing family posts: the owner publishes a story,
 * approves it, and sets it to Public before it can appear here. The section
 * and its stories are kept out of search engines.
 */
import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";
import { JournalListing } from "@/components/site/journal-listing";
import { FAMILY_SECTION_META, loadFamilyStories } from "@/lib/journal/content";

export const dynamic = "force-dynamic";

export const metadata: Metadata = withShareCard(
  {
    title: "Family Stories — Journal — Al Aminn",
    description: FAMILY_SECTION_META.description,
    alternates: { canonical: "/journal/family" },
    robots: { index: false, follow: false },
  },
  "/journal/family",
);

export default async function JournalFamilyPage() {
  const stories = await loadFamilyStories();
  return (
    <JournalListing
      title={FAMILY_SECTION_META.title}
      description={FAMILY_SECTION_META.description}
      stories={stories}
      emptyMessage={FAMILY_SECTION_META.empty}
    />
  );
}
