// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ServiceReviewsKit from "@/components/admin/kits/service-reviews";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ServiceReviewsKit Admin Governance UI", () => {
  it("renders non-blocking legacy inventory, governance reminders, and opens the New Service Proposal modal", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "sr_legacy_1",
                slug: "textbelt",
                serviceName: "Textbelt SMS",
                vendorName: "Textbelt",
                category: "sms_messaging",
                subcategory: "SMS",
                purpose: "Free quota outbound verification SMS",
                featuresAffected: "Notifications",
                integrationType: "api",
                officialWebsiteUrl: "https://textbelt.com",
                docsUrl: "https://textbelt.com",
                pricingModel: "free_tier",
                estimatedMonthlyCost: "$0",
                billingOwner: null,
                paidAccountRequired: false,
                accountSignupRequired: false,
                legalTermsAcceptanceRequired: false,
                dataSentToVendor: "customer_student_pii",
                dataReceivedStored: "Delivery status",
                privacyDpaTermsSummary: "Review DPA before sending live PII",
                securityReviewSummary: "HTTPS-only + SSRF DNS pinning",
                requiredEnvVars: "TEXTBELT_API_KEY",
                environmentScope: "local, staging, production",
                fallbackDegradedMode: "Email fallback",
                disableDisconnectProcedure: "Toggle off in Integration Hub",
                rollbackRemovalPlan: "Remove TEXTBELT_API_KEY",
                ownerActionRequired: null,
                approvalStatus: "approved_free_only",
                lifecycleState: "existing_legacy_unreviewed",
                isExistingLegacy: true,
                integrationRegistryId: "textbelt",
                conditions: null,
                decisionNotes: null,
                requestedByName: "System Inventory",
                reviewedByName: null,
                approvedByName: null,
                reviewedAt: null,
                approvedAt: null,
                nextReviewDate: null,
                renewalAt: null,
                trialExpiryAt: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
            reminders: [
              {
                id: "sr_legacy_1",
                serviceName: "Textbelt SMS",
                approvalStatus: "approved_free_only",
                lifecycleState: "existing_legacy_unreviewed",
                reasons: ["key_rotation_due"],
              },
            ],
            countsByStatus: { approved_free_only: 1, pending_review: 0 },
            categories: [
              { id: "sms_messaging", label: "SMS / WhatsApp / Messaging Providers" },
              { id: "partner_webhook", label: "Partner APIs & Webhooks" },
            ],
            approvalStatuses: ["draft", "pending_review", "approved_free_only", "approved_production"],
            lifecycleStates: ["existing_legacy_unreviewed", "proposed", "active"],
            permissions: {
              canPropose: true,
              canManage: true,
              canApprove: true,
              isOwner: true,
            },
          },
          meta: { total: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<ServiceReviewsKit />);

    expect(await screen.findAllByText("Textbelt SMS")).not.toHaveLength(0);
    expect(fetchMock).toHaveBeenCalled();

    const proposeBtn = screen.getByRole("button", { name: /propose new service/i });
    fireEvent.click(proposeBtn);

    expect(await screen.findByText(/Business Purpose & Justification/i)).toBeInTheDocument();
  });
});
