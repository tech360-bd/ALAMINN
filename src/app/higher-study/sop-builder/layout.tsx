import type { Metadata } from "next";
import { buildHigherStudyMetadata } from "@/lib/higher-study/seo";

/**
 * The builder itself is a client component, so its metadata lives in this
 * server layout. Without it the page inherited the section title and the
 * section canonical (/higher-study).
 */
export const metadata: Metadata = buildHigherStudyMetadata({
  title: "SOP Builder — Draft a Statement of Purpose",
  description:
    "Assemble a structured Statement of Purpose draft in eight steps: academic background, projects, work experience, motivation, programme and university choice, skills and career goals. You review and edit every line before submitting.",
  path: "/higher-study/sop-builder",
  keywords: [
    "statement of purpose",
    "SOP builder",
    "SOP draft",
    "study abroad application",
    "postgraduate application",
    "higher study",
  ],
});

export default function SopBuilderLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
