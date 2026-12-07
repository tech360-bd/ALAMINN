import { cn } from "@/lib/utils";
import { SectionImage } from "@/components/site/sections/section-primitives";
import type { SectionImageData } from "@/lib/section-images";

/**
 * Page hero and section header for the public pages outside the homepage.
 *
 * Both put the copy on the left and the topic's picture on the right, in
 * the same standard frame the homepage uses, so a picture looks the same
 * wherever its topic appears. Without a picture they are the plain,
 * left-aligned text block the pages already had.
 */

export function PageHero({
  eyebrow,
  title,
  description,
  image,
  children,
  className,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  image: SectionImageData;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        /* `items-center` against a 3:4/1:1 portrait left a column of dead
           space whenever the copy was shorter than the picture. Align to the
           top and let the picture sit in a 16:10 frame, so both columns
           start on the same line. */
        "grid gap-8 lg:grid-cols-12 lg:items-start lg:gap-10",
        className,
      )}
    >
      <div className="min-w-0 lg:col-span-7">
        {eyebrow && (
          <span className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-primary">
            {eyebrow}
          </span>
        )}
        <h1 className="mb-6 font-display text-[clamp(2.5rem,4vw,3.75rem)] font-bold leading-[1.05] tracking-[-0.03em] text-balance">
          {title}
        </h1>
        {description && (
          <p className="mb-8 text-lg leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
        {children}
      </div>
      <div className="min-w-0 lg:col-span-5">
        {/* The hero picture keeps its own intended framing: a headshot stays
            a portrait disc and is never force-cropped into a landscape box
            (that cut the top of the head and chin off /media). Only the
            generic landscape/square frames are normalised here. */}
        <SectionImage
          {...image}
          shape={image.shape === "circle" ? "circle" : "landscape"}
          priority
          sizes="(max-width: 1023px) 100vw, 40vw"
        />
      </div>
    </div>
  );
}

export function PageSectionHeader({
  eyebrow,
  title,
  description,
  image,
  className,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  image?: SectionImageData;
  className?: string;
}) {
  const copy = (
    <>
      {eyebrow && (
        <span className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-primary">
          {eyebrow}
        </span>
      )}
      <h2 className="mb-4 font-display text-[clamp(1.875rem,2.8vw,2.5rem)] font-bold leading-tight tracking-[-0.02em] text-balance">
        {title}
      </h2>
      {description && (
        <p className="text-lg leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
    </>
  );

  if (!image) {
    return <div className={cn("max-w-3xl", className)}>{copy}</div>;
  }

  /* Section headers take an optional thumbnail, not a banner.
     - A 16:10 picture beside a one-line title left 200px+ of empty column
       under the text (the `/insights` gap).
     - A full-width banner per section turns the whole site into a photo
       essay: 14 sections meant 14 more AI-portrait shots, several of them
       near-duplicates of the same scene.
     The picture is a small anchored reference at the right of the heading
     row, so the type carries the hierarchy and photos stay page-level. */
  return (
    <div
      className={cn(
        "flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between sm:gap-8",
        className,
      )}
    >
      <div className="min-w-0 max-w-3xl">{copy}</div>
      <div className="shrink-0">
        <SectionImage
          {...image}
          shape="landscape"
          sizes="200px"
          className="w-[200px] max-w-full sm:w-[220px]"
        />
      </div>
    </div>
  );
}
