import type { Metadata } from "next";

/**
 * Staff reporting surface behind the sign-in gate: keep it out of search
 * results even if it is ever linked from a public page.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
