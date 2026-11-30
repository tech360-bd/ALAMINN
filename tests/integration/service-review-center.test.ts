import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], {
    encoding: "utf8",
  }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  process.env.JWT_SECRET = "service-review-jwt-secret-at-least-32-bytes-long";
  process.env.INTEGRATION_ENCRYPTION_KEY = "c".repeat(64);
  return { isolatedDbPath: file };
});

import { vi } from "vitest";
import { db } from "@/lib/db";
import { AUTH_COOKIE, createToken } from "@/lib/auth/jwt";
import { GET as listServiceReviews, POST as proposeServiceReview } from "@/app/api/v1/admin/service-reviews/route";
import { POST as decideServiceReviewRoute } from "@/app/api/v1/admin/service-reviews/[id]/decision/route";
import { GET as exportServiceReviewsCsv } from "@/app/api/v1/admin/service-reviews/export/route";
import { GET as getIntegrations, PUT as updateIntegration } from "@/app/api/v1/admin/integrations/route";
import { assertIntegrationAllowedToEnable } from "@/lib/service-reviews/service";

describe("Section 5 — Service Review & Approval Center Governance", () => {
  afterAll(async () => {
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  async function makeActor(role: string, tag: string) {
    const id = `${tag}-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
    const user = await db.user.create({
      data: { id, email: `${id}@example.invalid`, name: id, role, status: "active" },
    });
    const session = await db.adminSession.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    const token = await createToken(user.id, role, {
      sessionId: session.id,
      email: user.email,
      name: user.name,
      sessionVersion: user.sessionVersion,
    });
    return { user, cookie: `${AUTH_COOKIE}=${token}` };
  }

  it("inventories existing baseline integrations non-destructively while gating new services, blocking self-approval, and enforcing OWNER authorization on paid/PII services", async () => {
    const admin = await makeActor("EXECUTIVE_ASSISTANT", "sr-admin");
    const superAdmin = await makeActor("SUPER_ADMIN", "sr-sa");
    const owner = await makeActor("OWNER", "sr-owner");

    // 1. Listing auto-inventories existing baseline integrations without blocking them
    const listRes = await listServiceReviews(
      new NextRequest("http://localhost/api/v1/admin/service-reviews", {
        headers: { cookie: admin.cookie },
      }),
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.data.items.length).toBeGreaterThanOrEqual(10);
    expect(listBody.data.categories.length).toBe(10);
    expect(listBody.data.approvalStatuses.length).toBe(10);
    expect(listBody.data.lifecycleStates.length).toBe(16);

    // 2. Existing baseline integration ("textbelt") remains 100% unblocked when enabling in Integration Hub!
    const enableLegacyRes = await updateIntegration(
      new NextRequest("http://localhost/api/v1/admin/integrations", {
        method: "PUT",
        headers: {
          cookie: superAdmin.cookie,
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: "textbelt",
          enabled: true,
          values: { apiKey: "TEXTBELT" },
        }),
      }),
    );
    expect(enableLegacyRes.status).toBe(200);

    // Integration Hub GET exposes governance metadata
    const intListRes = await getIntegrations(
      new NextRequest("http://localhost/api/v1/admin/integrations", {
        headers: { cookie: superAdmin.cookie },
      }),
    );
    expect(intListRes.status).toBe(200);
    const intListJson = await intListRes.json();
    const textbeltEntry = intListJson.data.integrations.find((i: { id: string }) => i.id === "textbelt");
    expect(textbeltEntry?.governance?.isExistingLegacy).toBe(true);

    // 3. Rejects secret values inside `requiredEnvVars`
    const badSecretEnvRes = await proposeServiceReview(
      new NextRequest("http://localhost/api/v1/admin/service-reviews", {
        method: "POST",
        headers: { cookie: admin.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          serviceName: "Bad Secret Proposal",
          category: "ai_provider",
          purpose: "Testing secret leak prevention in env var field",
          requiredEnvVars: "OPENAI_API_KEY=sk-1234567890abcdefghijklmnop",
        }),
      }),
    );
    expect(badSecretEnvRes.status).toBe(400);

    // 4. Propose a NEW paid + PII service ("Acme Paid CRM")
    const createRes = await proposeServiceReview(
      new NextRequest("http://localhost/api/v1/admin/service-reviews", {
        method: "POST",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          serviceName: "Acme Paid CRM",
          vendorName: "Acme Corp",
          category: "partner_webhook",
          purpose: "Sync outbound student leads with Acme enterprise CRM.",
          featuresAffected: "CRM Pipeline",
          integrationType: "api",
          officialWebsiteUrl: "https://acme.example.com",
          pricingModel: "paid",
          paidAccountRequired: true,
          accountSignupRequired: true,
          legalTermsAcceptanceRequired: true,
          dataSentToVendor: "customer_student_pii",
          requiredEnvVars: "ACME_CRM_API_KEY, ACME_CRM_SIGNING_SECRET",
          integrationRegistryId: "acme-paid-crm",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).data;

    // 5. Mandatory gate: unapproved new service CANNOT be enabled!
    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "development")).rejects.toThrow(/approval/i);
    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "production")).rejects.toThrow(/production approval/i);

    // Submit for review
    const submitRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${created.id}/decision`, {
        method: "POST",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "submit_for_review" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(submitRes.status).toBe(200);

    // 6. Self-approval by requester (`superAdmin`) is strictly prohibited -> 403 `self_approval_denied`!
    const selfApproveRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${created.id}/decision`, {
        method: "POST",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "approve_production" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(selfApproveRes.status).toBe(403);
    expect((await selfApproveRes.json()).errors).toContain("self_approval_denied");

    // 7. Even a DIFFERENT `SUPER_ADMIN` cannot approve a paid/PII service — requires explicit `OWNER`!
    const secondSuperAdmin = await makeActor("SUPER_ADMIN", "sr-sa-2");
    const nonOwnerApproveRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${created.id}/decision`, {
        method: "POST",
        headers: { cookie: secondSuperAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "approve_production" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(nonOwnerApproveRes.status).toBe(403);
    expect((await nonOwnerApproveRes.json()).errors).toContain("owner_authorization_required");

    // 8. `OWNER` approves for staging first -> allowed in staging, STILL blocked in production!
    const stagingApproveRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${created.id}/decision`, {
        method: "POST",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve_staging_only",
          decisionNotes: "Approved for staging sandbox evaluation only.",
        }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(stagingApproveRes.status).toBe(200);
    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "development")).resolves.toBeUndefined();
    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "production")).rejects.toThrow(/production approval/i);

    // 9. `OWNER` approves for production -> allowed in production!
    const prodApproveRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${created.id}/decision`, {
        method: "POST",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve_production",
          decisionNotes: "DPA signed and billing approved by Owner.",
        }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(prodApproveRes.status).toBe(200);
    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "production")).resolves.toBeUndefined();

    // 10. Emergency pause immediately suspends and blocks enabling (and disables live Integration Hub toggle if linked)!
    const pauseLegacyTextbelt = await db.serviceReview.findFirst({ where: { serviceKey: "textbelt" } });
    expect(pauseLegacyTextbelt).not.toBeNull();
    const pauseRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${pauseLegacyTextbelt!.id}/decision`, {
        method: "POST",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "emergency_pause",
          decisionNotes: "Temporary emergency pause drill.",
        }),
      }),
      { params: Promise.resolve({ id: pauseLegacyTextbelt!.id }) },
    );
    expect(pauseRes.status).toBe(200);
    await expect(assertIntegrationAllowedToEnable("textbelt", "production")).rejects.toThrow(/suspended/i);

    // 11. Formula-safe CSV export succeeds for authorized roles
    const csvRes = await exportServiceReviewsCsv(
      new NextRequest("http://localhost/api/v1/admin/service-reviews/export", {
        headers: { cookie: owner.cookie },
      }),
    );
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain("Acme Paid CRM");
    expect(csvText).toContain("approved_production");
  });
});
