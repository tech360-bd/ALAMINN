/**
 * /journal/[slug] — one journal story (Life Moment, Travel Story, Social
 * Story or Research note). A slug that belongs to a professional article
 * is redirected to /articles/[slug]; anything that is not published and
 * reachable is a 404.
 */
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { shareMetadata } from "@/lib/seo/page-metadata";
import { resolveSiteUrl, siteUrlPath } from "@/lib/site-url";
import { serializeJsonLd } from "@/lib/json-ld";
import { JournalStory } from "@/components/site/journal-story";
import { SECTION_META, loadArticleBySlug, loadJournalStory } from "@/lib/journal/content";
import { normalizeJournalSection } from "@/lib/journal/visibility";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

const NOINDEX = { index: false, follow: false } as const;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const story = await loadJournalStory(slug);
  if (!story) return { title: "Story not found", robots: NOINDEX };
  return {
    title: story.title,
    description: story.summary || undefined,
    ...shareMetadata({
      title: story.title,
      description: story.summary,
      path: `/journal/${encodeURIComponent(slug)}`,
      image: story.cover?.url ?? null,
      type: "article",
      publishedTime: story.date,
      authors: ["Al Aminn"],
    }),
    robots: story.unlisted ? NOINDEX : undefined,
  };
}

export default async function JournalStoryPage({ params }: Params) {
  const { slug } = await params;
  const story = await loadJournalStory(slug);
  if (!story) {
    // A professional article keeps its own address.
    const article = await loadArticleBySlug(slug);
    if (article && article.kind === "article") {
      redirect(`/articles/${encodeURIComponent(slug)}`);
    }
    notFound();
  }

  const section = normalizeJournalSection(story.kind);
  const backHref = section ? `/journal/${section}` : "/journal";
  const backLabel = section ? `All ${SECTION_META[section].title}` : "Back to the Journal";

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@type": "Article",
            headline: story.title,
            description: story.summary,
            image: story.cover ? [story.cover.url] : undefined,
            author: { "@type": "Person", name: "Al Aminn", url: resolveSiteUrl() },
            publisher: {
              "@type": "Organization",
              name: "Alaminn.info",
              url: resolveSiteUrl(),
            },
            datePublished: story.date,
            mainEntityOfPage: {
              "@type": "WebPage",
              "@id": siteUrlPath(`/journal/${encodeURIComponent(slug)}`),
            },
            articleSection: story.kindLabel,
            inLanguage: "en",
          }),
        }}
      />
      <JournalStory story={story} backHref={backHref} backLabel={backLabel} />
    </>
  );
}
