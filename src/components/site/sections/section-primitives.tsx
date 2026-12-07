import Image from "next/image";
import { cn } from "@/lib/utils";
import type { ImageShape, SectionImageData } from "@/lib/section-images";

/**
 * Shared section shell, heading and image.
 *
 * All three are plain markup with a CSS reveal, so every section that uses
 * them is complete without JavaScript. They used framer-motion, which left
 * the heading invisible until hydration.
 */

/**
 * The standard frames. Every picture is shown in the frame that matches its
 * own proportions, at one standard width, so nothing is stretched into a
 * shape it does not have and no two sections show the same picture at
 * wildly different sizes.
 */
const FRAME: Record<
  Exclude<ImageShape, "circle">,
  { aspect: string; width: string }
> = {
  landscape: { aspect: "aspect-[16/10]", width: "max-w-[48rem]" },
  wide: { aspect: "aspect-[21/9]", width: "" },
  square: { aspect: "aspect-square", width: "max-w-[32.5rem]" },
  tall: { aspect: "aspect-[3/4]", width: "max-w-[26.25rem]" },
  story: { aspect: "aspect-[9/16]", width: "max-w-[18.75rem]" },
  // The picture's own proportions. The frame follows the file, so nothing
  // is cropped; the image is capped by width and height instead.
  native: { aspect: "", width: "max-w-[32.5rem]" },
};

/** Standard width of the circular portrait. */
const DISC_WIDTH = "max-w-[20rem]";

/**
 * One picture for a section or a page, in a standard frame.
 *
 * `shape` comes from the picture's own entry in `src/lib/section-images.ts`
 * (default `landscape`). A portrait uses `circle`: a raised disc with a
 * ring, which is the 3D treatment the owner asked for. The disc and the
 * frames are plain CSS in `globals.css`; the 3D tilt is a hover
 * enhancement and never hides or moves the picture itself.
 */
export function SectionImage({
  src,
  alt,
  focus = "50% 50%",
  shape = "landscape",
  sizes = "(max-width: 1023px) 100vw, 40vw",
  priority = false,
  dark = false,
  fill = false,
  className,
}: SectionImageData & {
  sizes?: string;
  priority?: boolean;
  dark?: boolean;
  /** Drop the standard width and fill the column the frame sits in. */
  fill?: boolean;
  className?: string;
}) {
  if (shape === "circle") {
    return (
      <div
        className={cn(
          "imgf-disc",
          !fill && DISC_WIDTH,
          dark && "imgf-disc--dark",
          className,
        )}
      >
        <span className="imgf-disc__halo" aria-hidden="true" />
        <div className="imgf-disc__frame">
          <div className="imgf-disc__photo">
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
          <span className="imgf-disc__gloss" aria-hidden="true" />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "imgf mx-auto w-full",
        FRAME[shape].aspect,
        !fill && FRAME[shape].width,
        dark ? "imgf--dark" : "border-ink-200 dark:border-blue-800/30",
        className,
      )}
    >
      {shape === "native" ? (
        // No crop at all: the image keeps its own aspect ratio and the frame
        // grows around it. Capped in height so a tall picture cannot take
        // over the section.
        <Image
          src={src}
          alt={alt}
          width={1200}
          height={1200}
          sizes={sizes}
          priority={priority}
          className="block h-auto max-h-[30rem] w-full object-contain"
          style={{ objectPosition: focus }}
        />
      ) : (
        <Image
          src={src}
          alt={alt}
          fill
          sizes={sizes}
          priority={priority}
          className="object-cover"
          style={{ objectPosition: focus }}
        />
      )}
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
            "mb-4 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-eyebrow",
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
          "font-display text-[clamp(2.25rem,3vw,3rem)] font-bold leading-[1.08] tracking-[-0.028em] text-balance",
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
          {/* Keep the picture's own frame. Forcing every image into the
              16:10 landscape frame cropped 58–65% out of the owner's
              portrait-oriented art (and 79% out of the lifestyle shot),
              cutting the subject's head off. Only the treatment changes
              now: a disc for the hero portrait, the native frame for
              everything else. */}
          <SectionImage
            {...image}
            shape={image.shape === "circle" ? "circle" : "native"}
            sizes="(max-width: 1023px) 100vw, 40vw"
            dark={dark}
          />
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
        "relative scroll-mt-24 overflow-x-clip px-4 py-16 sm:px-6 sm:py-20 lg:py-24",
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
