import { cn } from "@/lib/utils";
import { type CoverRatio, normalizeCoverRatio } from "@/lib/journal/visibility";

/**
 * Cover picture for a journal story, a family story or a case study.
 *
 * The picture is shown in the frame the record names (`ratio`), cropped
 * around its focal point (`focus`, e.g. "50% 20%"), with the optional
 * caption underneath. A record without a cover renders nothing, so a
 * record without a picture stays valid everywhere.
 */

const RATIO_CLASS: Record<CoverRatio, string> = {
  "16:10": "aspect-[16/10]",
  "4:3": "aspect-[4/3]",
  "1:1": "aspect-square",
  "3:4": "aspect-[3/4]",
  "9:16": "aspect-[9/16]",
  "21:9": "aspect-[21/9]",
};

export interface CoverData {
  url: string;
  alt: string;
  focus?: string | null;
  caption?: string | null;
  ratio?: string | null;
}

export function JournalCover({
  cover,
  className,
  priority = false,
  showCaption = true,
}: {
  cover: CoverData | null | undefined;
  className?: string;
  priority?: boolean;
  showCaption?: boolean;
}) {
  const url = cover?.url?.trim();
  if (!cover || !url) return null;
  if (!url.startsWith("/") && !url.startsWith("https://")) return null;

  const ratio = normalizeCoverRatio(cover.ratio);
  return (
    <figure
      className={cn(
        "overflow-hidden rounded-2xl border bg-muted shadow-sm",
        className,
      )}
    >
      <div className={cn("relative w-full overflow-hidden", RATIO_CLASS[ratio])}>
        {/* A plain <img>: the size of an owner-uploaded cover is not known at build time. */}
        <img
          src={url}
          alt={cover.alt || ""}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          className="h-full w-full object-cover"
          style={cover.focus ? { objectPosition: cover.focus } : undefined}
        />
      </div>
      {showCaption && cover.caption ? (
        <figcaption className="px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          {cover.caption}
        </figcaption>
      ) : null}
    </figure>
  );
}
