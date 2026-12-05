import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Community",
  description: "Public groups and discussions on Alaminn.info.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
