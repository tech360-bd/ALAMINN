import type { Metadata } from "next";
import { withShareCard } from "@/lib/seo/page-metadata";

/**
 * The directory is a client component, so its metadata lives in this server
 * layout. Without it the page inherited the root title and the root share card.
 */
export const metadata: Metadata = withShareCard(
  {
    title: "ALO Education Data Directory — Institutions, Programmes & Sources",
    description:
      "Browse the institutions, programmes, requirement records and sources held in the ALO Education data directory, with the verification status of each record.",
  },
  "/ecosystem/alo-education/directory",
);

export default function DirectoryLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
