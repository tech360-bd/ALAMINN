import type { Metadata } from "next";
import IntegrationsKit from "@/components/admin/kits/integrations";
import { WorkspaceFrame } from "@/components/admin/workspace-frame";

export const metadata: Metadata = { title: "Integration Hub", robots: { index: false, follow: false } };
export default function Page() {
  return (
    <WorkspaceFrame id="integrations">
      <IntegrationsKit headingLevel="h2" />
    </WorkspaceFrame>
  );
}
