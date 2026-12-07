/**
 * /journal/family/[id] — one family story.
 *
 * Reachable only when the owner published it, approved it, and set it to
 * Public or Unlisted. Anything else is a 404 — the page never reveals that
 * a private story exists. Family stories are never indexed.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { shareMetadata } from "@/lib/seo/page-metadata";
import { JournalStory } from "@/components/site/journal-story";
import { FAMILY_SECTION_META, loadFamilyStory } from "@/lib/journal/content";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const NOINDEX = { index: false, follow: false } as const;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const story = await loadFamilyStory(id);
  if (!story) return { title: "Story not found", robots: NOINDEX };
  return {
    title: story.title,
    description: story.summary || undefined,
    ...shareMetadata({
      title: story.title,
      description: story.summary,
      path: `/journal/family/${encodeURIComponent(id)}`,
      image: story.cover?.url ?? null,
      type: "article",
      publishedTime: story.date,
    }),
    robots: NOINDEX,
  };
}

export default async function JournalFamilyStoryPage({ params }: Params) {
  const { id } = await params;
  const story = await loadFamilyStory(id);
  if (!story) notFound();
  return (
    <JournalStory
      story={story}
      backHref="/journal/family"
      backLabel={`All ${FAMILY_SECTION_META.title}`}
    />
  );
}
