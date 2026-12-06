import Link from "next/link";
import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { StoryCard } from "@/lib/journal/content";
import { JournalCover } from "./journal-cover";

/** One story in a listing: its cover (when it has one), title and date. */
export function JournalCard({
  story,
  showKind = true,
}: {
  story: StoryCard;
  showKind?: boolean;
}) {
  return (
    <Link
      href={story.href}
      className="group block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
    >
      <Card className="h-full overflow-hidden transition-all hover:border-primary/40 hover:shadow-md">
        {story.cover ? (
          <JournalCover
            cover={story.cover}
            showCaption={false}
            className="rounded-none border-0 border-b shadow-none"
          />
        ) : null}
        <CardContent className="flex h-full flex-col gap-2 p-5">
          {(showKind || story.category) && (
            <div className="flex flex-wrap items-center gap-2">
              {showKind && <Badge variant="secondary">{story.kindLabel}</Badge>}
              {story.category && (
                <Badge variant="outline">{story.category.replace(/-/g, " ")}</Badge>
              )}
            </div>
          )}
          <h3 className="text-lg font-semibold leading-snug group-hover:text-primary">
            {story.title}
          </h3>
          {story.summary && (
            <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
              {story.summary}
            </p>
          )}
          <div className="mt-auto flex items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
            <time dateTime={story.date}>{formatStoryDate(story.date)}</time>
            {story.readingMinutes ? (
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" /> {story.readingMinutes} min
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

/** A date such as "6 Dec 2026", stable across server and browser. */
export function formatStoryDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
