import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Community",
  description:
    "Public groups and discussions on Alaminn.info — join conversations on operations, education, AI and business growth.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
