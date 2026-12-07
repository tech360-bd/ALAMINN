"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence, useScroll, useSpring } from "framer-motion";
import { ArrowUp, MapPin } from "lucide-react";
import { NAV_LINKS } from "@/lib/site-data";

/**
 * Three complementary scroll utilities rendered as fixed overlays:
 * 1. A thin gradient progress bar pinned to the top of the viewport.
 * 2. A back-to-top button that fades in after the user scrolls past 600px.
 * 3. A section depth indicator — a small floating pill at bottom-right that
 *    shows the current section name as you scroll (uses NAV_LINKS data).
 *
 * All respect reduced-motion via framer-motion's spring smoothing.
 */
export function ScrollUtilities() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 28,
    restDelta: 0.001,
  });
  const [showTop, setShowTop] = useState(false);
  const [activeSection, setActiveSection] = useState<string>("home");

  // Scroll-spy: determine which section is in view (mirrors Navbar logic)
  useEffect(() => {
    const sectionIds = NAV_LINKS.map((l) => l.href.replace("#", ""));

    const onScroll = () => {
      setShowTop(window.scrollY > 600);

      // Section spy — same threshold as Navbar (200px from top)
      const target = 200;
      let current = sectionIds[0];
      for (const id of sectionIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        const top = el.getBoundingClientRect().top;
        if (top <= target) current = id;
        else break;
      }

      setActiveSection(current);
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Derive display label from NAV_LINKS
  const sectionLabel = useMemo(
    () => NAV_LINKS.find((l) => l.href.replace("#", "") === activeSection)?.label ?? activeSection,
    [activeSection],
  );

  // Show the pill only after scrolling past the first viewport and when
  // we have a valid section that is NOT "home" (home pill is redundant).
  const sectionVisible = activeSection !== "home" && showTop;

  return (
    <>
      {/* Top scroll-progress bar — sits above the fixed navbar (z-50) */}
      <motion.div
        aria-hidden
        style={{ scaleX }}
        className="fixed inset-x-0 top-0 z-[55] h-[3px] origin-left grad-momentum"
      />

      {/* Back-to-top */}
      <AnimatePresence>
        {showTop && (
          <motion.button
            initial={{ opacity: 0, scale: 0.6, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.6, y: 12 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            aria-label="Back to top"
            /* The Search launcher occupies the same 20px/bottom-24 slot at
               every width (bottom 24 + 48 = 72 px tall). Anchoring this arrow
               at sm:bottom-6 put it *inside* the Search button — the arrow
               covered the "S" and both controls were unclickable. Stack it
               above the launcher instead. */
            className="fixed bottom-24 left-5 z-40 inline-flex h-11 w-11 items-center justify-center rounded-full border border-blue-900/10 bg-white text-blue-700 shadow-lg transition-colors hover:bg-blue-50 hover:text-blue-800 sm:bottom-24"
          >
            <ArrowUp className="h-5 w-5" />
          </motion.button>
        )}
      </AnimatePresence>

      {/*
        Section depth indicator.

        A scroll aid, not content — so it must not sit on the page. History:
        at sm:bottom-6 it rendered underneath the 56px support launcher and
        lost its right-hand end; moved up, it cleared the launcher but landed
        on card copy instead (at 1440 it covered a sentence in #resources);
        and because it was a block box, a plain `hover` matched whenever the
        pointer was anywhere on that full-width row.

        It is now a small trigger that reveals the pill on hover or keyboard
        focus. Visibility is written as a plain inline style rather than by
        framer-motion: motion sets `opacity` inline, which silently beat every
        Tailwind opacity class, and its `mode="wait"` exit unmounted the pill
        mid-hover so it could never be clicked. The trigger itself stays
        mounted, so there is no unmount to race against.
      */}
      {sectionVisible && sectionLabel && (
        <div className="group fixed bottom-24 right-5 z-40 w-fit sm:bottom-24 sm:right-6">
          <button
            type="button"
            aria-label={`Currently viewing: ${sectionLabel}. Show section navigator.`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-blue-900/10 bg-white/90 text-orange-600 opacity-40 shadow-md backdrop-blur-sm transition-opacity hover:opacity-100 group-focus-within:opacity-100"
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {/* Anchored to the trigger's right edge so the label grows leftwards
              inside the viewport, and hidden with `invisible` rather than only
              transparent — a transparent box still swallows pointer events. */}
          <div className="invisible pointer-events-none absolute bottom-10 right-0 w-max opacity-0 transition-opacity duration-200 group-hover:visible group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:visible group-focus-within:pointer-events-auto group-focus-within:opacity-100">
            <button
              type="button"
              onClick={() => {
                const el = activeSection ? document.getElementById(activeSection) : null;
                el?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-blue-900/10 bg-white/95 px-3 py-1.5 shadow-md backdrop-blur-sm transition-colors hover:bg-blue-50 hover:shadow-lg"
            >
              <MapPin className="h-3 w-3 text-orange-600" aria-hidden="true" />
              <span className="text-label font-semibold uppercase tracking-wider text-ink-700">
                {sectionLabel}
              </span>
              <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-blue-500" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
