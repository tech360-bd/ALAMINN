import type { Metadata } from "next";
import { buildHigherStudyMetadata } from "@/lib/higher-study/seo";

/**
 * The builder itself is a client component, so its metadata lives in this
 * server layout. Without it the page inherited the section title and the
 * section canonical (/higher-study).
 */
export const metadata: Metadata = buildHigherStudyMetadata({
  title: "Research Proposal Builder — Draft a PhD or Masters Proposal",
  description:
    "Assemble a structured research proposal draft in nine steps: problem and gap, objectives and questions, methodology, data and analysis, ethics, feasibility, timeline and references. Human academic review is required before submission.",
  path: "/higher-study/proposal-builder",
  keywords: [
    "research proposal",
    "proposal builder",
    "PhD proposal",
    "masters proposal",
    "research methodology",
    "higher study",
  ],
});

export default function ProposalBuilderLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
