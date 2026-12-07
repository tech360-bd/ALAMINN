"use client";

/**
 * PhotoGallery — premium masonry-style gallery of REAL, user-provided
 * photos with a full-screen Lightbox viewer.
 *
 * Truth & evidence governance: every image is a real photo provided by
 * Al Aminn (stored in /public/gallery). No fabricated or AI-generated
 * photos of people, offices or events are used. Captions are descriptive.
 *
 * Depth is plain CSS (Block 9): the grid is one perspective, every card is
 * a 3D context and the caption sits on its own plane above the photo. The
 * reveal runs without JavaScript, the caption is always readable on touch,
 * and reduced motion gets the same cards without the transforms.
 */
import { useState } from "react";
import Image from "next/image";
import { Camera, Filter } from "lucide-react";
import { GALLERY_ITEMS, type GalleryItem } from "@/lib/site-data";
import { Lightbox, LightboxZoomHint, type LightboxImage } from "@/components/site/lightbox";
import { cn } from "@/lib/utils";

const CATEGORIES = ["All", "Portrait", "Workspace", "Project", "Event"] as const;
type CategoryFilter = (typeof CATEGORIES)[number];

export function PhotoGallery() {
  const [filter, setFilter] = useState<CategoryFilter>("All");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const items =
    filter === "All"
      ? GALLERY_ITEMS
      : GALLERY_ITEMS.filter((i) => i.category === filter);

  const lightboxImages: LightboxImage[] = items.map((i) => ({
    src: i.src,
    alt: i.alt,
    caption: i.caption,
  }));

  const openAt = (item: GalleryItem) => {
    const idx = items.findIndex((i) => i.src === item.src);
    if (idx >= 0) setLightboxIndex(idx);
  };

  return (
    <section
      id="gallery"
      aria-labelledby="gallery-heading"
      className="relative overflow-hidden py-20 sm:py-24 lg:py-28"
    >
      {/* Soft ambient background */}
      <div className="absolute inset-0 grad-ambient opacity-60" aria-hidden="true" />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.04]"
        aria-hidden="true"
        style={{
          backgroundImage:
            "radial-gradient(circle, #0B63CE 1px, transparent 1px)",
          backgroundSize: "28px 28px",
        }}
      />

      <div className="relative mx-auto max-w-[1320px] px-4 sm:px-6">
        {/* Heading */}
        <div className="mx-auto max-w-2xl text-center">
          <div className="rise-in inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-orange-700">
            <Camera className="h-3.5 w-3.5" />
            Photo Gallery
          </div>
          <h2
            id="gallery-heading"
            className="rise-in mt-4 font-display text-3xl font-extrabold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl text-balance [text-wrap:balance]"
          >
            Workspace, projects & moments
          </h2>
          <p className="rise-in mt-4 text-base text-ink-500 sm:text-lg">
            Real photos from Al Aminn&apos;s workspace, projects and events.
            Click any image to view it full-screen.
          </p>
        </div>

        {/* Filter pills */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-ink-500 dark:text-ink-300">
            <Filter className="h-3.5 w-3.5" />
            Filter
          </span>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              aria-pressed={filter === cat}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 focus-visible:ring-offset-1",
                // orange-700, not orange-600: white on the brand orange is
                // 3.2:1, under the 4.5:1 the small chip label needs.
                filter === cat
                  ? "border-orange-300 bg-orange-chip text-white shadow-orange"
                  : "border-ink-200 bg-white text-ink-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700",
              )}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Masonry grid */}
        {/* Explicit row heights: with aspect-ratio only, the square cards set
            the row height and a `row-span-2` feature could not stretch, which
            left a large hole beside it. Every row is one square tall; the
            feature takes two of them. Cards must fill their cell, so no card
            sets its own aspect-ratio — the square shape comes from the row
            height matching the column width. */}
        <div className="pg-grid mt-10 grid auto-rows-[220px] grid-cols-2 gap-3 sm:gap-4 sm:auto-rows-[250px] md:grid-cols-3 lg:auto-rows-[340px]">
          {items.map((item, i) => (
            <button
              key={item.src}
              type="button"
              onClick={() => openAt(item)}
              style={{ animationDelay: `${(i % 4) * 70}ms` }}
              className={cn(
                "pg-card pg-rise group relative rounded-2xl border border-blue-900/10 bg-white shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 focus-visible:ring-offset-2",
                // Full width on phones, where it closes the two-column grid
                // without a gap; a wide closing band from tablet up.
                item.span === "wide" && "col-span-1 md:col-span-2",
                // A full-width banner on phones and a two-row feature on
                // desktop. The phone banner plus five squares is an even eight
                // cells, so the two-column grid ends flush.
                item.span === "tall" &&
                  "col-span-2 row-span-1 lg:col-span-1 lg:row-span-2",
              )}
            >
              {/* The photo plane: image, caption backing and glare. The
                  backing and the glare are pseudo-elements in CSS. */}
              <span className="pg-card__media">
                <Image
                  src={item.src}
                  alt={item.alt}
                  fill
                  sizes="(max-width: 768px) 50vw, (max-width: 1280px) 33vw, 25vw"
                  className="pg-card__img object-cover"
                />
              </span>
              <span className="pg-card__caption">
                <span className="block text-label font-bold uppercase tracking-widest text-orange-300">
                  {item.category}
                </span>
                <span className="mt-0.5 block text-xs font-semibold leading-snug text-white">
                  {item.caption}
                </span>
              </span>
              <LightboxZoomHint className="pg-card__hint" />
            </button>
          ))}
        </div>
      </div>

      <Lightbox
        images={lightboxImages}
        index={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onIndexChange={setLightboxIndex}
      />
    </section>
  );
}
