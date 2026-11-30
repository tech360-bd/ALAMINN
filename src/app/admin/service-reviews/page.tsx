import type { Metadata } from "next";
import ServiceReviewsKit from "@/components/admin/kits/service-reviews";

export const metadata: Metadata = {
  title: "Service Review & Approval Center",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <ServiceReviewsKit />;
}
