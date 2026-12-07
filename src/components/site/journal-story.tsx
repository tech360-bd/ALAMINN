import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Calendar, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PublicPage } from "@/components/site/public-chrome";
import { type StoryDetail, paragraphs } from "@/lib/journal/content";
import { JournalCover } from "./journal-cover";
import { JournalEmbed } from "./journal-embed";
import { formatStoryDate } from "./journal-card";

/**
 * One story, read on its own page: cover, title, date, text, gallery,
 * the source it was curated from and an authorized official embed.
 *
 * Journal and family stories do not carry a comment thread: the Journal is
 * the owner's own publication, not a discussion board.
 */
export function JournalStory({
  story,
  backHref,
  backLabel,
}: {
  story: StoryDetail;
  backHref: string;
  backLabel: string;
}) {
  let sourceHost: string | null = null;
  if (story.sourceUrl) {
    try {
      sourceHost = new URL(story.sourceUrl).hostname.replace(/^www\./, "");
    } catch {
      sourceHost = null;
    }
  }

  return (
    <PublicPage>
      <article className="container mx-auto max-w-3xl px-4 py-16 sm:py-20">
        <Link
          href={backHref}
          className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3 w-3" /> {backLabel}
        </Link>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{story.kindLabel}</Badge>
          {story.category && (
            <Badge variant="outline">{story.category.replace(/-/g, " ")}</Badge>
          )}
          {story.unlisted && <Badge variant="outline">Unlisted</Badge>}
        </div>

        <h1 className="mb-4 text-4xl font-bold tracking-tight sm:text-5xl">{story.title}</h1>

        {story.kind !== "family" && story.summary && (
          <p className="mb-6 text-xl leading-relaxed text-muted-foreground">{story.summary}</p>
        )}

        <div className="mb-10 flex flex-wrap items-center gap-4 border-b pb-6 text-sm text-muted-foreground">
          <span className="flex items-center gap-1">
            <Calendar className="h-4 w-4" />
            <time dateTime={story.date}>{formatStoryDate(story.date)}</time>
          </span>
          {story.readingMinutes ? (
            <span className="flex items-center gap-1">
              <Clock className="h-4 w-4" /> {story.readingMinutes} min read
            </span>
          ) : null}
        </div>

        {story.cover ? <JournalCover cover={story.cover} priority className="mb-10" /> : null}

        <div className="prose prose-lg max-w-none space-y-4">
          {paragraphs(story.body).map((text, index) => (
            <p key={index} className="whitespace-pre-wrap leading-relaxed text-foreground/85">
              {text}
            </p>
          ))}
        </div>

        <JournalEmbed url={story.embedUrl} title={story.title} />

        {story.gallery.length > 0 && (
          <section className="mt-10" aria-label="Pictures">
            <div className="grid gap-4 sm:grid-cols-2">
              {story.gallery.map((item, index) => (
                <JournalCover
                  key={`${item.url}-${index}`}
                  cover={{ url: item.url, alt: item.alt, focus: item.focus, ratio: "4:3" }}
                  showCaption={false}
                />
              ))}
            </div>
          </section>
        )}

        {story.sourceUrl && sourceHost && (
          <p className="mt-10 text-sm text-muted-foreground">
            Originally shared on{" "}
            <a
              href={story.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              {sourceHost} <ArrowUpRight className="h-3 w-3" />
            </a>
          </p>
        )}

        {story.tags.length > 0 && (
          <div className="mt-10 border-t pt-6">
            <h2 className="mb-2 text-sm font-semibold uppercase text-muted-foreground">Tags</h2>
            <div className="flex flex-wrap gap-2">
              {story.tags.map((tag) => (
                <Badge key={tag} variant="outline">
                  {tag}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </article>
    </PublicPage>
  );
}
