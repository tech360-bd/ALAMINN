import type { Metadata } from "next";
import MarketingKit from "@/components/admin/kits/marketing";
import { WorkspaceFrame } from "@/components/admin/workspace-frame";

export const metadata: Metadata = { title: "Marketing Campaign Kit", robots: { index: false, follow: false } };
export default function Page() {
  return (
    <WorkspaceFrame id="campaigns">
      <MarketingKit headingLevel="h2" />
    </WorkspaceFrame>
  );
}
