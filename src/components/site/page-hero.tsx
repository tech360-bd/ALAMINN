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
        "grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-12",
        className,
      )}
    >
      <div className="min-w-0 lg:col-span-7">
        {eyebrow && (
          <span className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-primary">
            {eyebrow}
          </span>
        )}
        <h1 className="mb-6 text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">
          {title}
        </h1>
        {description && (
          <p className="mb-8 text-lg leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
        {children}
      </div>
      <div className="lg:col-span-5">
        <SectionImage {...image} priority />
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
      <h2 className="mb-4 text-3xl font-bold tracking-tight sm:text-4xl">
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

  return (
    <div
      className={cn(
        "grid gap-8 lg:grid-cols-12 lg:items-center lg:gap-12",
        className,
      )}
    >
      <div className="min-w-0 lg:col-span-7">{copy}</div>
      <div className="lg:col-span-5">
        <SectionImage {...image} />
      </div>
    </div>
  );
}
