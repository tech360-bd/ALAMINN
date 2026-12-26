import Link from "next/link";
import { ArrowRight, Calendar } from "lucide-react";
import { PROFILE } from "@/lib/site-data";

/**
 * Hero — Block 1 of the homepage.
 *
 * Clean, centred and spacious: one eyebrow, the single H1 promise, one
 * supporting paragraph, two actions and a quiet trust bar. No portrait
 * avatar, no node diagram and no ambient glow — the operating model now
 * lives in its own flat section further down the page
 * (`operating-model-section.tsx`), and the background is a solid
 * slate-50 surface with hairline borders.
 *
 * The copy is server-rendered and never starts from a hidden state, so
 * the headline is the first paint and stays readable without JavaScript.
 *
 * Claims: every line here is approved or verified in
 * docs/CLAIM_REGISTER.md. The owner withdrew the "Trusted Executive
 * Platform" badge and the "8 nodes / Signals Active / AI Governed" card.
 */

/** Trust bar directly under the CTAs — short, factual, no metrics invented. */
const TRUST_BAR = [
  "Bangladesh-Based · Global Reach",
  "8 Expertise Modules",
  "AI & CRM Systems",
  "UK/Global Higher Ed",
];

export function Hero() {
  return (
    <section
      id="home"
      className="grad-ambient relative overflow-hidden border-b border-slate-200/80 dark:border-slate-800"
    >
      <div className="relative mx-auto max-w-5xl px-4 pt-32 pb-16 text-center sm:px-6 sm:pt-40 sm:pb-20 lg:pt-44 lg:pb-24">
        {/* Eyebrow — plain uppercase tracking text with a single dot. */}
        <p className="hero-rise inline-flex items-center gap-2.5 text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
          <span
            className="h-1.5 w-1.5 rounded-full bg-blue-600"
            aria-hidden="true"
          />
          Executive Operations · Growth · AI Systems
        </p>

        {/* One primary colour (#0F172A), one accent (royal blue #0B63CE). */}
        <h1 className="type-display mx-auto mt-6 max-w-4xl text-balance text-[#0F172A] dark:text-white">
          Transforming Strategy Into{" "}
          <span className="text-blue-600 dark:text-blue-400">
            Scalable Operations & AI Systems.
          </span>
        </h1>

        <p className="hero-rise mx-auto mt-6 max-w-2xl text-base leading-[1.6] text-pretty text-slate-600 [animation-delay:120ms] dark:text-slate-300 sm:text-lg">
          {PROFILE.supporting}
        </p>

        {/* data-hero-chrome lets the floating site chrome step aside while
            these actions sit at the bottom of the viewport. */}
        <div
          data-hero-chrome
          className="hero-rise mt-9 flex flex-col items-center justify-center gap-3 [animation-delay:200ms] sm:flex-row"
        >
          <Link
            href="#contact"
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#0F172A] px-6 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-[#0B63CE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B63CE] focus-visible:ring-offset-2 sm:w-auto"
          >
            <Calendar className="h-4 w-4" aria-hidden="true" />
            Schedule a Meeting
          </Link>

          <Link
            href="#impact"
            className="group inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-6 text-sm font-semibold whitespace-nowrap text-slate-900 transition-colors hover:border-[#0B63CE] hover:text-[#0B63CE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B63CE] focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-transparent dark:text-slate-100 dark:hover:border-blue-400 dark:hover:text-blue-300 sm:w-auto"
          >
            Explore Impact & Work
            <ArrowRight
              className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </Link>
        </div>

        {/* Trust / metrics bar — four quiet facts under a hairline. */}
        <ul
          data-hero-trust
          aria-label="Operating context"
          className="hero-rise mx-auto mt-14 grid max-w-4xl grid-cols-2 gap-x-4 gap-y-5 border-t border-slate-200 pt-8 [animation-delay:280ms] lg:grid-cols-4 lg:gap-y-0 lg:divide-x lg:divide-slate-200 dark:border-slate-800 dark:lg:divide-slate-800"
        >
          {TRUST_BAR.map((item) => (
            <li key={item} className="px-2 lg:px-4">
              <span className="block text-[13px] leading-snug font-medium text-slate-600 dark:text-slate-300 sm:text-sm">
                {item}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
