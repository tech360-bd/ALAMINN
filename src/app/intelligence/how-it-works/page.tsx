import type { Metadata } from "next";
import Link from "next/link";
import { IntelligenceShell, IntelligencePageHeader } from "@/components/intelligence/public-shell";

export const metadata: Metadata = {
  title: "How it works · ALAMINN Intelligence Grid",
  description:
    "The execution sequence behind the Intelligence Grid: planning, approval, queueing, execution, validation — and the point at which it deliberately stops.",
  alternates: { canonical: "/intelligence/how-it-works" },
};

const STAGES = [
  {
    name: "CREATED",
    title: "A task exists",
    body: "Someone with the operate permission describes an objective and a lead agent. The task is recorded with an owner, a deadline and a reference. Nothing has run.",
  },
  {
    name: "PLANNED",
    title: "A plan is written",
    body: "The objective is decomposed into steps, each tagged with the agent that will perform it and whether the step is reversible. The plan is persisted before execution, so a failure leaves a record rather than a gap.",
  },
  {
    name: "APPROVAL_REQUIRED",
    title: "It waits for a person",
    body: "If the task is approval-gated — which is the default — it parks here. A separate permission is needed to release it. The person who approves is recorded by identity and timestamp.",
  },
  {
    name: "QUEUED",
    title: "Accepted, not started",
    body: "The task is eligible to run. Queueing is not execution; the runner picks it up and records every attempt.",
  },
  {
    name: "RUNNING",
    title: "Agents work, in sequence where it matters",
    body: "Independent steps may run in parallel. A step that depends on another waits for it. A step that cannot be reversed records its attempt before it fires, so a crash does not cause a blind retry.",
  },
  {
    name: "VALIDATING",
    title: "Output is checked against the plan",
    body: "Every declared requirement is tested. A task cannot reach the next stage merely because an agent produced text — that a reply exists is not evidence that the reply is correct.",
  },
  {
    name: "COMPLETED",
    title: "Done, with evidence",
    body: "Reached only from VALIDATING. The evidence pack records what each step produced, which model served it, and what was validated.",
  },
] as const;

const OTHER_OUTCOMES = [
  {
    name: "FAILED",
    body: "A step failed and the failure was classified. The classification decides whether a retry is safe.",
  },
  {
    name: "BLOCKED",
    body: "A precondition is missing — for example no model provider holds a credential. The reason is stored, and no output is invented to hide the gap.",
  },
  {
    name: "NEEDS_HUMAN_REVIEW",
    body: "A step was interrupted while doing something irreversible. Whether the external effect happened is unknown, so a machine does not guess.",
  },
  {
    name: "CANCELLED",
    body: "A person stopped it. The reason is required and recorded.",
  },
  {
    name: "EXPIRED",
    body: "The deadline passed before the task completed. It is not silently retried on the next day.",
  },
] as const;

export default function HowItWorksPage() {
  return (
    <IntelligenceShell current="/intelligence/how-it-works">
      <IntelligencePageHeader
        eyebrow="Operating model"
        title="How work actually moves"
        lede="A task does not go from a request to a result. It goes through seven states, two of which exist specifically to stop it, and four of which represent outcomes other than success."
      />

      <div className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6">
        <section>
          <h2 className="font-display text-lg font-extrabold tracking-tight text-ink-950 dark:text-white">
            The happy path
          </h2>
          <ol className="mt-6 space-y-0">
            {STAGES.map((stage, index) => (
              <li key={stage.name} className="relative flex gap-4 pb-7 last:pb-0">
                {index < STAGES.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute left-[0.6875rem] top-6 h-full w-px bg-ink-200 dark:bg-blue-900/50"
                  />
                )}
                <span className="relative z-10 mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-blue-700 bg-white text-[0.5625rem] font-bold text-blue-700 dark:bg-ink-950 dark:text-blue-300">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[0.6875rem] font-bold text-blue-800 dark:bg-blue-950/50 dark:text-blue-300">
                      {stage.name}
                    </code>
                    <h3 className="text-[0.9375rem] font-bold text-ink-950 dark:text-white">{stage.title}</h3>
                  </div>
                  <p className="mt-1.5 max-w-3xl text-[0.875rem] leading-relaxed text-ink-600 dark:text-blue-200/75">
                    {stage.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-14">
          <h2 className="font-display text-lg font-extrabold tracking-tight text-ink-950 dark:text-white">
            The other five outcomes
          </h2>
          <p className="mt-2 max-w-2xl text-[0.875rem] leading-relaxed text-ink-600 dark:text-blue-200/80">
            A system that only describes its success path is not describing itself. These are the states
            that exist because things go wrong, and each carries a stored reason.
          </p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {OTHER_OUTCOMES.map((outcome) => (
              <div
                key={outcome.name}
                className="rounded-xl border border-ink-200 bg-white p-4 dark:border-blue-900/40 dark:bg-ink-900/50"
              >
                <code className="font-mono text-[0.6875rem] font-bold text-rose-700 dark:text-rose-300">
                  {outcome.name}
                </code>
                <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/70">
                  {outcome.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-14 rounded-2xl border border-ink-200 bg-ink-50/60 p-6 dark:border-blue-900/40 dark:bg-ink-900/30">
          <h2 className="font-display text-lg font-extrabold tracking-tight text-ink-950 dark:text-white">
            Two things we deliberately do not do
          </h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <div>
              <h3 className="text-[0.875rem] font-bold text-ink-950 dark:text-white">
                We do not retry irreversible actions
              </h3>
              <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/70">
                Sending an email, publishing a page, deleting a record: if one of these is interrupted,
                retrying it can double the effect. The task stops for review instead, and a person
                establishes whether the action happened before it happens again.
              </p>
            </div>
            <div>
              <h3 className="text-[0.875rem] font-bold text-ink-950 dark:text-white">
                We do not call a reply a result
              </h3>
              <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/70">
                An agent returning text is the middle of the process, not the end. The output is checked
                against the requirements the plan declared. If it does not pass, the task does not
                complete — it fails with a reason.
              </p>
            </div>
          </div>
        </section>

        <div className="mt-10 flex flex-wrap gap-3">
          <Link
            href="/intelligence/security"
            className="inline-flex h-10 items-center rounded-lg bg-blue-700 px-4 text-[0.875rem] font-semibold text-white hover:bg-blue-800"
          >
            How execution is isolated
          </Link>
          <Link
            href="/intelligence/documentation"
            className="inline-flex h-10 items-center rounded-lg border border-ink-300 bg-white px-4 text-[0.875rem] font-semibold text-ink-800 hover:bg-ink-50 dark:border-blue-800 dark:bg-ink-900 dark:text-blue-100"
          >
            Read the architecture notes
          </Link>
        </div>
      </div>
    </IntelligenceShell>
  );
}
