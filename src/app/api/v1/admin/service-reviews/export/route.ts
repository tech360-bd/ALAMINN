import { NextRequest } from "next/server";
import type { ServiceReview } from "@prisma/client";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { streamCursorCsvResponse, yyyymmdd, type CsvColumn } from "@/lib/csv";
import { serializeServiceReview, syncExistingServiceInventory } from "@/lib/service-reviews/service";

export const dynamic = "force-dynamic";

type ExportRow = ReturnType<typeof serializeServiceReview>;

const COLUMNS: CsvColumn<ExportRow>[] = [
  { header: "ID", get: (r) => r.id },
  { header: "Slug", get: (r) => r.slug },
  { header: "Service Name", get: (r) => r.serviceName },
  { header: "Vendor", get: (r) => r.vendorName ?? "" },
  { header: "Category", get: (r) => r.category },
  { header: "Subcategory", get: (r) => r.subcategory ?? "" },
  { header: "Origin", get: (r) => (r.isExistingLegacy ? "existing_legacy" : "newly_proposed") },
  { header: "Approval Status", get: (r) => r.approvalStatus },
  { header: "Lifecycle State", get: (r) => r.lifecycleState },
  { header: "Integration Type", get: (r) => r.integrationType },
  { header: "Pricing Model", get: (r) => r.pricingModel },
  { header: "Owner Auth Required", get: (r) => (r.requiresOwnerAuthorization ? "yes" : "no") },
  { header: "Data Sent", get: (r) => r.dataSentToVendor },
  { header: "Required Env Vars", get: (r) => r.requiredEnvVars ?? "" },
  { header: "Requested By", get: (r) => r.requestedByName ?? "" },
  { header: "Reviewed By", get: (r) => r.reviewedByName ?? "" },
  { header: "Approved By", get: (r) => r.approvedByName ?? "" },
  { header: "Next Review Date", get: (r) => r.nextReviewDate ?? "" },
  { header: "Updated At", get: (r) => r.updatedAt.toISOString() },
];

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "service_reviews.export");
  if (guard.denied) return guard.response;

  await syncExistingServiceInventory();

  return streamCursorCsvResponse<ServiceReview, ExportRow>({
    filename: `service-reviews-${yyyymmdd()}.csv`,
    columns: COLUMNS,
    batchSize: 200,
    fetchBatch: ({ take, cursor }) =>
      db.serviceReview.findMany({
        take,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        orderBy: { id: "asc" },
      }),
    mapRow: (raw) => serializeServiceReview(raw),
  });
}
