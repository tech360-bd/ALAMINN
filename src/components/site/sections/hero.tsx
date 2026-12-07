import Link from "next/link";
import {
  ArrowUpRight,
  Calendar,
  ChevronDown,
  ChevronRight,
  MapPin,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { OperatingModel } from "@/components/site/operating-model";
import { PROFILE } from "@/lib/site-data";
import { SECTION_IMAGES } from "@/lib/section-images";
import { SectionImage } from "./section-primitives";

/**
 * Hero — Block 1 of the homepage.
 *
 * One promise (the H1), one supporting paragraph, two actions, and the
 * operating model as the visual proof. The copy is server-rendered and
 * never starts from a hidden state, so the headline is the first paint
 * and stays readable without JavaScript.
 *
 * Claims: every line here is approved or verified in
 * docs/CLAIM_REGISTER.md. The owner withdrew the "Trusted Executive
 * Platform" badge and the "8 nodes / Signals Active / AI Governed" card.
 */

/** Secondary line under the supporting paragraph. */
const DIFFERENTIATORS = [
  "Bangladesh-based",
  "Global reach",
  "8 expertise modules",
];

export function Hero() {
  return (
    <section
      id="home"
      className="relative overflow-hidden pt-24 pb-10 sm:pt-28 sm:pb-12 lg:pt-32 lg:pb-14"
    >
      {/* ===========================================================
          1. BACKGROUND — ambient gradient, layered depth, horizon
             grid, two slow orbs and a film-grain overlay
          =========================================================== */}
      <div className="absolute inset-0 grad-ambient" aria-hidden="true" />
      <div className="absolute inset-0 hero-depth" aria-hidden="true" />
      <div
        className="absolute inset-0 grid-bg-perspective opacity-50"
        aria-hidden="true"
      />
      <div className="hero-orb hero-orb--orange" aria-hidden="true" />
      <div className="hero-orb hero-orb--blue" aria-hidden="true" />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.022] noise-overlay"
        aria-hidden="true"
      />

      {/* ===========================================================
          2. CONTENT — copy on the left, operating model on the right
          =========================================================== */}
      <div className="relative mx-auto grid max-w-[1320px] items-center gap-10 px-4 sm:px-6 lg:grid-cols-[minmax(0,7.4fr)_minmax(0,5fr)] lg:gap-8">
        <div className="min-w-0">
          <p className="hero-rise inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1.5 text-label font-semibold uppercase tracking-[0.14em] text-balance text-orange-700 dark:border-orange-700/40 dark:bg-orange-900/30 dark:text-orange-300 sm:text-[12px] sm:tracking-[0.18em]">
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            Executive Operations{"\u00a0"}· Growth{"\u00a0"}· AI Systems
          </p>

          <h1 className="type-display mt-5 text-balance text-ink-950">
            <span className="block">Transforming Strategy Into</span>{" "}
            <span className="block">
              <span className="hero-text-connected">Scalable Operations</span>,
              Growth and{" "}
              <span className="hero-text-intelligent">Intelligent</span> Systems
            </span>
          </h1>

          <p className="hero-rise mt-5 max-w-xl text-base leading-relaxed text-pretty text-ink-600 dark:text-blue-200 sm:text-lg [animation-delay:120ms]">
            {PROFILE.supporting}
          </p>

          <p className="hero-rise mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-label font-medium uppercase tracking-[0.14em] text-ink-500 dark:text-blue-300 [animation-delay:180ms] sm:gap-x-2">
            {DIFFERENTIATORS.map((item, index) => (
              <span key={item} className="inline-flex items-center gap-2">
                {index > 0 && (
                  <span
                    className="hidden h-1 w-1 rounded-full bg-orange-400 sm:inline-block"
                    aria-hidden="true"
                  />
                )}
                {item}
              </span>
            ))}
          </p>

          {/* data-hero-chrome lets the floating site chrome step aside while
              these actions sit at the bottom of the viewport. */}
          <div
            data-hero-chrome
            className="hero-rise mt-7 flex flex-wrap items-center gap-3 [animation-delay:240ms]"
          >
            <Link
              href="#contact"
              className="group relative inline-flex h-12 items-center gap-2 overflow-hidden rounded-xl w-full justify-center bg-gradient-to-r from-orange-700 to-orange-600 px-4 text-[13px] font-semibold whitespace-nowrap text-white sm:w-auto sm:px-6 sm:text-sm transition-all duration-300 hover:scale-[1.02] hover:shadow-2xl hover:shadow-orange-600/40 animate-cta-glow-pulse lg:h-13 lg:px-7 lg:text-[15px]"
            >
              <span
                className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl"
                aria-hidden="true"
              >
                <span className="animate-cta-shimmer-slow absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/30 to-transparent" />
              </span>
              <Calendar className="relative h-4 w-4" aria-hidden="true" />
              <span className="relative">
                Schedule a Strategic Conversation
              </span>
              <ArrowUpRight
                className="relative h-4 w-4 transition-transform duration-300 group-hover:translate-x-1 group-hover:-translate-y-1"
                aria-hidden="true"
              />
            </Link>

            <Link
              href="#projects"
              className="group inline-flex h-12 items-center gap-2 rounded-xl w-full justify-center border border-blue-200 bg-blue-50/60 px-4 text-[13px] font-semibold whitespace-nowrap text-blue-700 sm:w-auto sm:px-6 sm:text-sm transition-all duration-300 hover:border-orange-300 hover:bg-orange-50/60 hover:shadow-md hover:shadow-orange-500/10 dark:border-blue-700/40 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:border-orange-400/50 dark:hover:bg-orange-900/20 lg:h-13 lg:px-7 lg:text-[15px]"
            >
              Explore the Ecosystem
              <ChevronRight
                className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1"
                aria-hidden="true"
              />
            </Link>
          </div>

          <div className="hero-rise mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-600 dark:text-ink-300 sm:text-[13px] [animation-delay:300ms]">
            <span className="group relative flex items-start gap-1.5">
              <MapPin
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
              <span>
                {PROFILE.trustLine}
                <span className="sr-only">Verified operating context.</span>
              </span>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink-900 px-2.5 py-1 text-label font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100"
              >
                Verified operating context
              </span>
            </span>
            <span className="group relative flex items-start gap-1.5">
              <ShieldCheck
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600"
                aria-hidden="true"
              />
              <span>
                Evidence-controlled publishing
                <span className="sr-only">No fabricated metrics.</span>
              </span>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink-900 px-2.5 py-1 text-label font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100"
              >
                No fabricated metrics
              </span>
            </span>
          </div>
        </div>

        <div className="hero-rise mx-auto w-full max-w-[420px] lg:mx-0 [animation-delay:160ms]">
          {/* The owner's portrait: a raised disc inside a ring. Kept compact
              so the operating model stays on the first screen. */}
          <SectionImage
            {...SECTION_IMAGES.hero}
            priority
            sizes="(max-width: 1023px) 260px, 260px"
            className="mx-auto mb-6 max-w-[260px] lg:mb-8"
          />
          <OperatingModel />
        </div>
      </div>

      {/* ===========================================================
          3. SCROLL INDICATOR
          =========================================================== */}
      {/* `relative` keeps the indicator above the absolutely positioned
          background layers, which otherwise paint over in-flow content. */}
      <div
        className="relative mt-12 hidden flex-col items-center gap-2 pointer-events-none pb-6 sm:flex sm:mt-14 lg:pb-8"
        aria-hidden="true"
      >
        <span className="text-label font-semibold uppercase tracking-[0.22em] text-ink-500 dark:text-blue-300">
          Scroll to explore
        </span>
        <ChevronDown className="animate-scroll-bounce h-4 w-4 text-orange-500" />
      </div>
    </section>
  );
}
