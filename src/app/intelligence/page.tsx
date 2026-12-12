import type { Metadata } from "next";
import Link from "next/link";
import { IntelligenceShell, IntelligencePageHeader } from "@/components/intelligence/public-shell";
import { GRID, PRINCIPLES, loadPublicCapabilities } from "@/lib/grid/public-content";

export const metadata: Metadata = {
  title: "ALAMINN Intelligence Grid · Server-native AI infrastructure",
  description:
    "One intelligence infrastructure, many capabilities, human-controlled execution. A server-native AI platform operated by Alaminn.info, with every capability status verified before it is advertised.",
  alternates: { canonical: "/intelligence" },
};

export const dynamic = "force-dynamic";

export default async function IntelligenceOverviewPage() {
  const { summary } = await loadPublicCapabilities();

  return (
    <IntelligenceShell current="/intelligence">
      <IntelligencePageHeader
        eyebrow="Alaminn.info · Intelligence infrastructure"
        title={GRID.name}
        lede={GRID.tagline}
      />

      {/* Status strip: the honest number, whatever it is. */}
      <section className="border-b border-ink-200 bg-white px-4 py-8 sm:px-6 dark:border-blue-900/40 dark:bg-ink-950">
        <div className="mx-auto grid w-full max-w-[1180px] gap-6 sm:grid-cols-3">
          <div>
            <p className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-ink-500 dark:text-blue-300/60">
              Capabilities confirmed
            </p>
            <p className="mt-1 font-display text-2xl font-extrabold text-ink-950 dark:text-white">
              {summary.available} of {summary.total}
            </p>
          </div>
          <div className="sm:col-span-2">
            <p className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-ink-500 dark:text-blue-300/60">
              What that means
            </p>
            <p className="mt-1 max-w-2xl text-[0.875rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
              {summary.sentence}
            </p>
          </div>
        </div>
      </section>

      <section className="px-4 py-14 sm:px-6">
        <div className="mx-auto w-full max-w-[1180px]">
          <h2 className="font-display text-2xl font-extrabold tracking-tight text-ink-950 dark:text-white">
            What this is
          </h2>
          <p className="mt-3 max-w-3xl text-[0.9375rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            The Intelligence Grid is a server-side platform for supervised AI work. Specialist agents
            plan and draft; a human approves before anything consequential happens; every action is
            recorded. It runs on our own infrastructure, not in a browser, and the public site you are
            reading is not where the work happens.
          </p>
          <p className="mt-3 max-w-3xl text-[0.9375rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            We are building it in public in one specific sense: the capability register on this site is
            the same register our administrators see. If a capability is not working, this site says so
            rather than describing it in the present tense and hoping.
          </p>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                href: "/intelligence/capabilities",
                title: "Capabilities",
                body: "What the platform can do today, grouped by capability class, each with its live status.",
              },
              {
                href: "/intelligence/services",
                title: "Services",
                body: "The engagements we offer, and which of them depend on a capability that is not yet confirmed.",
              },
              {
                href: "/intelligence/solutions",
                title: "Solutions",
                body: "Problem shapes rather than product names: what we would build for a given situation.",
              },
              {
                href: "/intelligence/how-it-works",
                title: "How it works",
                body: "Planning, approval, execution and validation — the actual sequence, including where it stops.",
              },
              {
                href: "/intelligence/security",
                title: "Security",
                body: "Access control, isolation, and the honest gap in our execution sandbox.",
              },
              {
                href: "/intelligence/documentation",
                title: "Documentation",
                body: "Architecture notes, API contracts and the operating model, written for review.",
              },
            ].map((card) => (
              <Link
                key={card.href}
                href={card.href}
                className="group rounded-2xl border border-ink-200 bg-white p-5 transition-colors hover:border-blue-300 dark:border-blue-900/40 dark:bg-ink-900/60 dark:hover:border-blue-700"
              >
                <h3 className="font-display text-base font-bold text-ink-950 group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-300">
                  {card.title}
                </h3>
                <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/70">
                  {card.body}
                </p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-ink-200 bg-ink-50/50 px-4 py-14 sm:px-6 dark:border-blue-900/40 dark:bg-ink-900/30">
        <div className="mx-auto w-full max-w-[1180px]">
          <h2 className="font-display text-2xl font-extrabold tracking-tight text-ink-950 dark:text-white">
            Eight principles, each enforced in code
          </h2>
          <p className="mt-2 max-w-2xl text-[0.875rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            These are constraints rather than values. Each one corresponds to a check the platform
            performs, and several of them currently block features we would like to offer.
          </p>
          <ul className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2">
            {PRINCIPLES.map((principle, index) => (
              <li key={principle.title} className="flex gap-3">
                <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-blue-100 text-[0.625rem] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3 className="text-[0.875rem] font-bold text-ink-950 dark:text-white">{principle.title}</h3>
                  <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/70">
                    {principle.body}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="px-4 py-14 sm:px-6">
        <div className="mx-auto w-full max-w-[1180px] rounded-2xl border border-ink-200 bg-gradient-to-br from-blue-700 to-blue-900 px-6 py-10 text-white sm:px-10 dark:border-blue-800">
          <h2 className="font-display text-2xl font-extrabold tracking-tight">
            Working with us starts with a conversation, not a form submission
          </h2>
          <p className="mt-3 max-w-2xl text-[0.9375rem] leading-relaxed text-blue-100">
            Describe the problem. We will tell you whether the Grid can help today, or whether you would
            be waiting on a capability we have not yet confirmed. A short, honest answer is more useful
            than a proposal.
          </p>
          <Link
            href="/intelligence/contact"
            className="mt-6 inline-flex h-11 items-center rounded-lg bg-white px-5 text-[0.875rem] font-semibold text-blue-800 hover:bg-blue-50"
          >
            Start an enquiry
          </Link>
        </div>
      </section>
    </IntelligenceShell>
  );
}
