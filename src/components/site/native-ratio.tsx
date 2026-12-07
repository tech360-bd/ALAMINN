"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";

/**
 * NativeRatioImage — a photo that keeps its own proportions.
 *
 * Hard-coding a frame (`aspect-[4/3]`, a fixed height) is what cropped the
 * owner out of his own photographs: the file was 1:1 and the frame 4:3, so
 * a third of the picture was cut. This wrapper reads the file's intrinsic
 * ratio on load and sizes the frame to it, capped so a very tall picture
 * cannot take over the layout. `object-contain` is the safe default when the
 * ratio is unknown (image not loaded yet, or `fill` not supplied).
 *
 * `cover` is still available, but it must be asked for explicitly, so an
 * accidental crop is a code change rather than a default.
 */
export function NativeRatioImage({
  maxHeight = "32rem",
  className,
  imgClassName,
  ...props
}: Omit<ImageProps, "fill"> & {
  /** Cap for very tall photos. */
  maxHeight?: string;
  className?: string;
  imgClassName?: string;
}) {
  const [ratio, setRatio] = useState<number | null>(null);

  return (
    <div
      className={className}
      style={
        ratio
          ? { aspectRatio: `${ratio}`, maxHeight, overflow: "hidden" }
          : { maxHeight, overflow: "hidden" }
      }
    >
      <Image
        {...props}
        width={1200}
        height={1200}
        className={imgClassName ?? "h-full w-full object-contain"}
        onLoad={(event) => {
          const img = event.currentTarget;
          if (img.naturalWidth && img.naturalHeight) {
            setRatio(img.naturalWidth / img.naturalHeight);
          }
          props.onLoad?.(event);
        }}
      />
    </div>
  );
}
