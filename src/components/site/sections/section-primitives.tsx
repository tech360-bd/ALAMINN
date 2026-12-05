import Image from "next/image";
import { cn } from "@/lib/utils";
import type { SectionImageData } from "@/lib/section-images";

/**
 * Shared section shell, heading and image.
 *
 * All three are plain markup with a CSS reveal, so every section that uses
 * them is complete without JavaScript. They used framer-motion, which left
 * the heading invisible until hydration.
 */

/**
 * One image for a section: a frame that crops to the subject. The frame is
 * 16:10 unless the caller gives another aspect; `avatar` is a circle.
 */
export function SectionImage({
  src,
  alt,
  focus = "50% 50%",
  sizes = "(max-width: 1023px) 100vw, 40vw",
  aspect = "aspect-[16/10]",
  shape = "frame",
  priority = false,
  dark = false,
  className,
}: SectionImageData & {
  sizes?: string;
  aspect?: string;
  shape?: "frame" | "avatar";
  priority?: boolean;
  dark?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative w-full overflow-hidden border bg-ink-900",
        shape === "avatar"
          ? "aspect-square rounded-full ring-2 ring-orange-500/40"
          : cn(aspect, "rounded-3xl shadow-soft"),
        dark ? "border-white/10" : "border-ink-200 dark:border-blue-800/30",
        className,
      )}
    >
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        className="object-cover"
        style={{ objectPosition: focus }}
      />
    </div>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "left",
  dark = false,
  image,
  className,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  align?: "left" | "center";
  dark?: boolean;
  image?: SectionImageData;
  className?: string;
}) {
  const copy = (
    <>
      {eyebrow && (
        <div
          className={cn(
            "mb-3 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em]",
            dark
              ? "bg-white/10 text-orange-300"
              : "bg-orange-50 text-orange-700 ring-1 ring-orange-200",
          )}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-orange-500 node-active" />
          {eyebrow}
        </div>
      )}
      <h2
        className={cn(
          "type-section text-balance",
          dark ? "text-white" : "text-ink-950",
        )}
      >
        {title}
      </h2>
      {description && (
        <p
          className={cn(
            "type-body mt-4 text-pretty",
            dark ? "text-blue-200" : "text-ink-600",
          )}
        >
          {description}
        </p>
      )}
    </>
  );

  // With an image the heading is a split header: the copy on the left and
  // the image on the right from 1024 px, stacked below that.
  if (image) {
    return (
      <div
        className={cn(
          "rise-in grid gap-8 lg:grid-cols-12 lg:items-center lg:gap-12",
          className,
        )}
      >
        <div className="min-w-0 lg:col-span-7">{copy}</div>
        <div className="lg:col-span-5">
          <SectionImage {...image} dark={dark} />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "rise-in max-w-3xl",
        align === "center" && "mx-auto text-center",
        className,
      )}
    >
      {copy}
    </div>
  );
}

export function SectionWrap({
  id,
  children,
  className,
  dark = false,
}: {
  id?: string;
  children: React.ReactNode;
  className?: string;
  dark?: boolean;
}) {
  return (
    <section
      id={id}
      className={cn(
        "relative scroll-mt-24 px-4 py-16 sm:px-6 sm:py-20 lg:py-24",
        dark ? "bg-ink-950 text-blue-100" : "bg-white dark:bg-background",
        className,
      )}
    >
      {/* Top gradient divider line with glow effect */}
      <div
        className="absolute inset-x-0 top-0 h-px opacity-50"
        style={{
          background:
            "linear-gradient(90deg, transparent, #0B63CE 25%, #F26113 75%, transparent)",
        }}
      />
      {/* Subtle glow under the divider */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-8 opacity-20 dark:opacity-10"
        style={{
          background:
            "linear-gradient(180deg, rgba(11,99,206,0.08), transparent)",
        }}
      />
      <div className="mx-auto max-w-[1320px]">{children}</div>
    </section>
  );
}
