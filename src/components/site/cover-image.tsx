import { cn } from "@/lib/utils";

/**
 * Cover picture for a content page (article, project).
 *
 * The address comes from the record's own `coverMedia` field, so the
 * picture is shown at its own proportions across the full column width —
 * nothing is cropped and nothing is stretched, whatever the owner
 * uploads. An address that is not a path on this site or an `https://`
 * address is not shown.
 */
export function CoverImage({
  src,
  alt,
  className,
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
}) {
  const url = src?.trim();
  if (!url) return null;
  if (!url.startsWith("/") && !url.startsWith("https://")) return null;

  return (
    <figure
      className={cn(
        "overflow-hidden rounded-2xl border bg-muted shadow-sm",
        className,
      )}
    >
      {/* A plain <img>: the size of an owner-uploaded cover is not known at build time. */}
      <img
        src={url}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="block h-auto w-full"
      />
    </figure>
  );
}
