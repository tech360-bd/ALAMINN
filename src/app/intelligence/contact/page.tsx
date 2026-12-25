import type { Metadata } from "next";
import Link from "next/link";
import { IntelligenceShell, IntelligencePageHeader } from "@/components/intelligence/public-shell";
import { EnquiryForm } from "@/components/intelligence/enquiry-form";

export const metadata: Metadata = {
  title: "Contact · ALAMINN Intelligence Grid",
  description:
    "Request access to the Intelligence Grid, discuss an engagement, or ask a question about a capability. Enquiries are read by a person.",
  alternates: { canonical: "/intelligence/contact" },
};

const CATEGORIES = [
  { value: "service-access", label: "Request access to the platform" },
  { value: "consultation", label: "Discuss an engagement" },
  { value: "integration", label: "Integration or API question" },
  { value: "partnership", label: "Partnership or reseller" },
  { value: "documentation", label: "Question about the documentation" },
  { value: "general", label: "Something else" },
];

export default function ContactPage() {
  return (
    <IntelligenceShell current="/intelligence/contact">
      <IntelligencePageHeader
        eyebrow="Contact"
        title="Tell us what you are trying to do"
        lede="One form, read by a person. If the platform cannot help yet, the reply will say so."
      />

      <div className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
          <div className="min-w-0 rounded-2xl border border-ink-200 bg-white p-5 sm:p-7 dark:border-blue-900/40 dark:bg-ink-900/50">
            <EnquiryForm categories={CATEGORIES} />
          </div>

          <aside className="space-y-5">
            <div className="rounded-xl border border-ink-200 bg-ink-50/70 p-5 dark:border-blue-900/40 dark:bg-ink-900/30">
              <h2 className="text-[0.875rem] font-bold text-ink-950 dark:text-white">What happens next</h2>
              <ol className="mt-3 space-y-2.5">
                {[
                  "Your enquiry is stored with a reference and a consent timestamp.",
                  "A person reads it. There is no automated scoring or drip sequence.",
                  "You get a reply at the address you gave, usually within two working days.",
                  "If the capability you need is not ready, the reply says which one and roughly when.",
                ].map((step, index) => (
                  <li
                    key={step}
                    className="flex gap-2.5 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/75"
                  >
                    <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[0.5625rem] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                      {index + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
            </div>

            <div className="rounded-xl border border-ink-200 bg-white p-5 dark:border-blue-900/40 dark:bg-ink-900/50">
              <h2 className="text-[0.875rem] font-bold text-ink-950 dark:text-white">Before you write</h2>
              <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/75">
                The capability register answers most availability questions. If you are unsure whether a
                capability exists, checking there first saves a round trip.
              </p>
              <Link
                href="/intelligence/capabilities"
                className="mt-3 inline-flex text-[0.8125rem] font-semibold text-blue-700 hover:underline dark:text-blue-300"
              >
                Open the capability register →
              </Link>
            </div>

            <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-5 dark:border-amber-800 dark:bg-amber-950/20">
              <h2 className="text-[0.875rem] font-bold text-amber-900 dark:text-amber-200">
                What not to send
              </h2>
              <p className="mt-2 text-[0.8125rem] leading-relaxed text-amber-900/85 dark:text-amber-200/75">
                Do not include credentials, personal data about other people, or confidential documents
                in this form. There is no secure upload here, and an enquiry is stored as plain text.
              </p>
            </div>

            <div className="rounded-xl border border-ink-200 bg-white p-5 dark:border-blue-900/40 dark:bg-ink-900/50">
              <h2 className="text-[0.875rem] font-bold text-ink-950 dark:text-white">Data</h2>
              <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-600 dark:text-blue-200/75">
                Your details are stored to answer this enquiry. Your IP is recorded only as a hash, for
                abuse prevention.{" "}
                <Link href="/legal/privacy" className="font-semibold text-blue-700 hover:underline dark:text-blue-300">
                  Privacy notice
                </Link>
                .
              </p>
            </div>
          </aside>
        </div>
      </div>
    </IntelligenceShell>
  );
}
