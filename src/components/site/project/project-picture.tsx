"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { CoverRatio } from "@/lib/journal/visibility";
import type { ProjectPictureView } from "@/lib/projects/content";

/**
 * One picture of a project, in the frame the project chose.
 *
 * The picture is cropped around its focal point, never stretched. When the
 * project names a separate phone composition, that one is used on small
 * screens instead of a crop that would cut the subject. A picture that
 * fails to load leaves a quiet placeholder in the same frame, so the page
 * never shows a broken-image icon and never jumps.
 */

const RATIO_CLASS: Record<CoverRatio, string> = {
  "16:10": "aspect-[16/10]",
  "4:3": "aspect-[4/3]",
  "1:1": "aspect-square",
  "3:4": "aspect-[3/4]",
  "9:16": "aspect-[9/16]",
  "21:9": "aspect-[21/9]",
};

export function ProjectPicture({
  picture,
  mobileAlt,
  priority = false,
  showCaption = true,
  className,
}: {
  picture: ProjectPictureView;
  /** Description of the phone composition, when it differs from the main one. */
  mobileAlt?: string | null;
  priority?: boolean;
  showCaption?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const url = picture.url?.trim();

  // A picture can fail before the browser has attached React's error
  // handler (the address answers 404 while the page is still loading).
  // Checking the finished image on mount catches that case too.
  useEffect(() => {
    const image = imageRef.current;
    if (image && image.complete && image.naturalWidth === 0) setFailed(true);
  }, [url]);

  if (!url) return null;

  const mobileUrl = picture.mobileUrl?.trim();
  const caption = showCaption ? picture.caption?.trim() : "";
  const credit = showCaption ? picture.credit?.trim() : "";

  return (
    <figure
      className={cn(
        "overflow-hidden rounded-2xl border border-ink-200 bg-ink-900 shadow-soft dark:border-blue-800/30",
        className,
      )}
    >
      <div className={cn("relative w-full overflow-hidden", RATIO_CLASS[picture.ratio])}>
        {failed ? (
          <div
            className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-900 via-ink-800 to-blue-950 px-6 text-center text-xs font-medium text-blue-200"
            role="img"
            aria-label={picture.alt}
          >
            Picture unavailable
          </div>
        ) : (
          <picture>
            {mobileUrl ? (
              <source media="(max-width: 639px)" srcSet={mobileUrl} />
            ) : null}
            {/* A plain <img>: an owner-uploaded picture has no size known at build time. */}
            <img
              ref={imageRef}
              src={url}
              alt={picture.alt}
              loading={priority ? "eager" : "lazy"}
              decoding="async"
              fetchPriority={priority ? "high" : "auto"}
              onError={() => setFailed(true)}
              className="h-full w-full object-cover"
              style={picture.focus ? { objectPosition: picture.focus } : undefined}
            />
          </picture>
        )}
      </div>
      {caption || credit ? (
        <figcaption className="bg-white px-4 py-3 text-xs leading-relaxed text-ink-500 dark:bg-ink-900 dark:text-blue-200">
          {caption}
          {credit ? (
            <span className="text-ink-400 dark:text-blue-300/70">
              {caption ? " " : ""}Credit: {credit}
            </span>
          ) : null}
        </figcaption>
      ) : null}
      {/* The phone composition can carry its own description. */}
      {mobileUrl && mobileAlt && mobileAlt !== picture.alt ? (
        <span className="sr-only">{mobileAlt}</span>
      ) : null}
    </figure>
  );
}
