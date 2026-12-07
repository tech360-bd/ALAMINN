"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Layers } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * StackDeck — tall, card-like content as a scroll-driven 3D deck.
 *
 * Eight cards laid out side by side in a grid are all competing for the same
 * glance, and each one has to be read by clicking it. Here the cards are
 * stacked on a single 3D plane: the deck sits in a tall scroll container and,
 * as you scroll, the top card tips out and the next one rises into place.
 *
 * Built so the content is never trapped:
 *  - every card is real DOM in reading order, so search engines and screen
 *    readers see all of it;
 *  - the deck works with no JavaScript at all (a scroll-snap list with plain
 *    CSS stacking), and the index/buttons are a JavaScript enhancement;
 *  - `prefers-reduced-motion` removes the 3D entirely and steps the cards
 *    without animation;
 *  - the height of the scroll container is derived from the card count, so a
 *    long deck cannot leave a dead band at the bottom.
 */

export type StackDeckItem = {
  id: string;
  /** Small line above the title. */
  eyebrow: string;
  title: string;
  description: string;
  /** Optional short bullets under the description. */
  points?: string[];
  actionLabel?: string;
  onOpen?: () => void;
};

export function StackDeck({
  items,
  label = "stack",
  className,
}: {
  items: StackDeckItem[];
  /** Used for the region label and the progress text. */
  label?: string;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  /* Keep "3 / 8" true. The scroll container snaps on its own, so this only
     reads which card is centred — it never drives scrolling. */
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const cards = Array.from(track.querySelectorAll<HTMLElement>(".sd__card"));
    if (cards.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        // The card with the largest visible share is the active one.
        let best = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          const index = cards.indexOf(entry.target as HTMLElement);
          if (entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            best = index;
          }
        }
        if (best >= 0) setActive(best);
      },
      { root: track, threshold: [0.25, 0.5, 0.75, 1] },
    );
    cards.forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [items.length]);

  /* Bring card `index` to the centre of the deck. */
  const goTo = useCallback((index: number) => {
    const track = trackRef.current;
    if (!track) return;
    const card = track.querySelectorAll<HTMLElement>(".sd__card")[index];
    if (!card) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? ("auto" as const)
      : ("smooth" as const);
    track.scrollTo({
      top: card.offsetTop - (track.clientHeight - card.offsetHeight) / 2,
      behavior,
    });
  }, []);

  return (
    <div className={cn("sd", className)}>
      {/* Progress + step controls. Plain CSS fallback hides them if the deck
          cannot scroll (no JS), because scroll proxies stay usable. */}
      <div className="mb-3 flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-2 text-label font-semibold uppercase tracking-[0.16em] text-ink-500 dark:text-blue-200/70">
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          {annotate(label, active, items.length)}
        </span>
        <div className="flex items-center gap-1.5" aria-hidden="true">
          {items.map((item, i) => (
            <button
              key={item.id}
              type="button"
              onClick={() => goTo(i)}
              tabIndex={-1}
              className={cn(
                "h-1.5 rounded-full transition-all duration-300",
                i === active
                  ? "w-6 bg-orange-600 dark:bg-orange-400"
                  : "w-1.5 bg-ink-300 dark:bg-blue-800",
              )}
            />
          ))}
        </div>
      </div>

      <div className="sd__viewport">
        <div
          ref={trackRef}
          className="sd__track"
          role="region"
          aria-label={`${label}: ${items.length} cards, scroll to step through`}
          tabIndex={0}
        >
          <div className="sd__deck">
            {items.map((item, i) => (
              <article
                key={item.id}
                className="sd__card"
                data-state={
                  i < active ? "past" : i === active ? "current" : "next"
                }
                style={{ "--sd-index": i } as React.CSSProperties}
                aria-current={i === active ? "step" : undefined}
              >
                <span className="sd__badge">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0">
                  <span className="block text-eyebrow text-orange-700 dark:text-orange-300">
                    {item.eyebrow}
                  </span>
                  <h3 className="sd__title font-display">{item.title}</h3>
                  <p className="mt-1.5 text-supporting leading-relaxed text-ink-600 dark:text-blue-200">
                    {item.description}
                  </p>
                  {item.points && item.points.length > 0 && (
                    <ul className="mt-3 space-y-1.5">
                      {item.points.map((point) => (
                        <li
                          key={point}
                          className="flex items-start gap-2 text-label text-ink-600 dark:text-blue-200/80"
                        >
                          <span
                            className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-blue-600 dark:bg-blue-400"
                            aria-hidden="true"
                          />
                          {point}
                        </li>
                      ))}
                    </ul>
                  )}
                  {item.onOpen && (
                    <button
                      type="button"
                      onClick={item.onOpen}
                      className="mt-4 inline-flex items-center gap-1.5 text-label font-semibold text-blue-700 dark:text-blue-300"
                    >
                      {item.actionLabel ?? "Open"}
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** "Expertise modules · 3 / 8" — keeps the label text instead of a raw index. */
function annotate(label: string, active: number, total: number) {
  return `${label} ${active + 1} / ${total}`;
}
