import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { PublicPage } from "@/components/site/public-chrome";
import type { StoryCard } from "@/lib/journal/content";
import { JournalCard } from "./journal-card";
import { JournalNav } from "./journal-nav";

/** A full section page: heading, section links and the stories. */
export function JournalListing({
  title,
  description,
  stories,
  emptyMessage,
}: {
  title: string;
  description: string;
  stories: StoryCard[];
  emptyMessage: string;
}) {
  return (
    <PublicPage>
      <section className="container mx-auto max-w-7xl px-4 py-16 sm:py-20">
        <header className="mb-8 max-w-3xl">
          <h1 className="mb-4 text-4xl font-bold tracking-tight sm:text-5xl">{title}</h1>
          <p className="text-lg leading-relaxed text-muted-foreground">{description}</p>
        </header>
        <JournalNav className="mb-10" />
        {stories.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center text-muted-foreground">
              {emptyMessage}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {stories.map((story) => (
              <JournalCard key={story.id} story={story} showKind={false} />
            ))}
          </div>
        )}
      </section>
    </PublicPage>
  );
}

/** One section of the Journal hub. Renders nothing when it has no stories. */
export function JournalSectionBlock({
  title,
  href,
  stories,
  viewAllLabel = "View all",
}: {
  title: string;
  href: string;
  stories: StoryCard[];
  viewAllLabel?: string;
}) {
  if (stories.length === 0) return null;
  return (
    <section className="mt-14">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-4">
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
        <Link href={href} className="text-sm font-medium text-primary hover:underline">
          {viewAllLabel} →
        </Link>
      </div>
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {stories.map((story) => (
          <JournalCard key={story.id} story={story} />
        ))}
      </div>
    </section>
  );
}
