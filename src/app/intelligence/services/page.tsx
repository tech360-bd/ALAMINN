import type { Metadata } from "next";
import Link from "next/link";
import { IntelligenceShell, IntelligencePageHeader } from "@/components/intelligence/public-shell";
import { SERVICE_OFFERS, loadPublicCapabilities } from "@/lib/grid/public-content";

export const metadata: Metadata = {
  title: "Services · ALAMINN Intelligence Grid",
  description:
    "The engagements offered through the Intelligence Grid, each labelled with whether the capability behind it is confirmed available today.",
  alternates: { canonical: "/intelligence/services" },
};

export const dynamic = "force-dynamic";

export default async function ServicesPage() {
  const { items } = await loadPublicCapabilities();
  const statusOf = (key: string) => items.find((item) => item.key === key)?.status ?? "NOT_CONFIGURED";

  return (
    <IntelligenceShell current="/intelligence/services">
      <IntelligencePageHeader
        eyebrow="Services"
        title="What we will take on"
        lede="Six engagements. Each names the capability it depends on, so you can see before you write to us whether it is ready or still in development."
      />

      <div className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6">
        <ul className="space-y-4">
          {SERVICE_OFFERS.map((offer) => {
            const status = statusOf(offer.requiresCapability);
            const ready = status === "AVAILABLE";
            return (
              <li
                key={offer.slug}
                className="rounded-2xl border border-ink-200 bg-white p-5 sm:p-6 dark:border-blue-900/40 dark:bg-ink-900/50"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-extrabold tracking-tight text-ink-950 dark:text-white">
                      {offer.title}
                    </h2>
                    <p className="mt-1.5 max-w-2xl text-[0.875rem] leading-relaxed text-ink-600 dark:text-blue-200/75">
                      {offer.summary}
                    </p>
                  </div>
                  <span
                    className={
                      ready
                        ? "inline-flex shrink-0 items-center rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[0.625rem] font-bold uppercase tracking-wide text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
                        : "inline-flex shrink-0 items-center rounded-full border border-ink-300 bg-ink-50 px-2.5 py-1 text-[0.625rem] font-bold uppercase tracking-wide text-ink-600 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-200/70"
                    }
                  >
                    {ready ? "Ready to scope" : "Dependency in development"}
                  </span>
                </div>

                <div className="mt-4 grid gap-3 border-t border-ink-200 pt-3 text-[0.8125rem] sm:grid-cols-2 dark:border-blue-900/30">
                  <p className="text-ink-600 dark:text-blue-200/70">
                    <span className="font-semibold text-ink-900 dark:text-blue-100">Who it suits: </span>
                    {offer.audience}
                  </p>
                  <p className="text-ink-600 dark:text-blue-200/70">
                    <span className="font-semibold text-ink-900 dark:text-blue-100">Depends on: </span>
                    <code className="rounded bg-ink-100 px-1 py-0.5 font-mono text-[0.75rem] dark:bg-blue-950/40">
                      {offer.requiresCapability}
                    </code>{" "}
                    — {status.replace(/_/g, " ").toLowerCase()}
                  </p>
                </div>

                {!ready && (
                  <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-[0.75rem] leading-relaxed text-ink-600 dark:bg-blue-950/30 dark:text-blue-200/70">
                    We will still talk to you about this. What we will not do is take a deposit for a
                    capability we have not yet proven. If you need it now, we will say so.
                  </p>
                )}
              </li>
            );
          })}
        </ul>

        <section className="mt-12 rounded-2xl border border-ink-200 bg-ink-50/60 p-6 dark:border-blue-900/40 dark:bg-ink-900/30">
          <h2 className="font-display text-lg font-extrabold tracking-tight text-ink-950 dark:text-white">
            What an engagement looks like
          </h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-3">
            {[
              {
                title: "Scoping",
                body: "We describe the task precisely enough to say whether it can be done with a confirmed capability. If it cannot, that is the answer.",
              },
              {
                title: "Build and review",
                body: "The workflow is built with explicit approval gates on anything irreversible. You see the gate, not just the result.",
              },
              {
                title: "Operate",
                body: "Runs are visible, their evidence is retained, and failures are reported with a reason rather than quietly retried.",
              },
            ].map((step, index) => (
              <div key={step.title}>
                <p className="text-[0.625rem] font-bold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">
                  Step {index + 1}
                </p>
                <h3 className="mt-1 text-[0.875rem] font-bold text-ink-950 dark:text-white">{step.title}</h3>
                <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/70">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <div className="mt-10 flex flex-wrap gap-3">
          <Link
            href="/intelligence/contact"
            className="inline-flex h-10 items-center rounded-lg bg-blue-700 px-4 text-[0.875rem] font-semibold text-white hover:bg-blue-800"
          >
            Discuss an engagement
          </Link>
          <Link
            href="/intelligence/capabilities"
            className="inline-flex h-10 items-center rounded-lg border border-ink-300 bg-white px-4 text-[0.875rem] font-semibold text-ink-800 hover:bg-ink-50 dark:border-blue-800 dark:bg-ink-900 dark:text-blue-100"
          >
            Check the capability register
          </Link>
        </div>
      </div>
    </IntelligenceShell>
  );
}
