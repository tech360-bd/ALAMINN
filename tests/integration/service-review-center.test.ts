import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], {
    encoding: "utf8",
  }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  process.env.JWT_SECRET = "service-review-jwt-secret-at-least-32-bytes-long";
  process.env.INTEGRATION_ENCRYPTION_KEY = "c".repeat(64);
  process.env.INTERNAL_SERVICE_SECRET = "d".repeat(64);
  process.env.MINI_SERVICE_NO_LISTEN = "1";
  return { isolatedDbPath: file };
});

import { db } from "@/lib/db";
import { AUTH_COOKIE, createToken } from "@/lib/auth/jwt";
import { INTEGRATIONS, type IntegrationDefinition } from "@/lib/integrations/registry";
import { settingKey } from "@/lib/integrations/store";
import { GET as listServiceReviews, POST as proposeServiceReview } from "@/app/api/v1/admin/service-reviews/route";
import { GET as getServiceReviewDetail, PUT as updateServiceReviewRoute } from "@/app/api/v1/admin/service-reviews/[id]/route";
import { POST as decideServiceReviewRoute } from "@/app/api/v1/admin/service-reviews/[id]/decision/route";
import { GET as exportServiceReviewsCsv } from "@/app/api/v1/admin/service-reviews/export/route";
import { POST as syncServiceReviewsRoute } from "@/app/api/v1/admin/service-reviews/sync/route";
import { GET as getIntegrations, PUT as updateIntegration } from "@/app/api/v1/admin/integrations/route";
import { POST as testIntegrationRoute } from "@/app/api/v1/admin/integrations/[id]/test/route";
import {
  assertIntegrationAllowedToEnable,
  syncExistingServiceInventory,
} from "@/lib/service-reviews/service";
import {
  MAX_RAW_EMAIL_INPUT_LENGTH,
  router as emailWorkerRouter,
  validateBoundedEmailAddress,
} from "../../mini-services/email-worker/index";

describe("Section 5 & Section 2 — Service Review Approval-Gate Hardening & Email-Worker Path Protection", () => {
  afterAll(async () => {
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  async function makeActor(role: string, tag: string) {
    const id = `${tag}-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
    const user = await db.user.create({
      data: { id, email: `${id}@example.invalid`, name: `Name ${tag}`, role, status: "active" },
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

  it("1–9. enforces frozen baseline preservation, blocks newly added registry & unknown & manual & sandbox-only & paid & self-approved & suspended providers, and keeps baseline sync idempotent", async () => {
    const admin = await makeActor("EXECUTIVE_ASSISTANT", "sr-admin");
    const superAdmin = await makeActor("SUPER_ADMIN", "sr-sa");
    const secondSuperAdmin = await makeActor("SUPER_ADMIN", "sr-sa-2");
    const soleOwner = await makeActor("OWNER", "sr-owner-sole");

    // Initial baseline sync via GET /api/v1/admin/service-reviews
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

    // [Test 1] Genuine pre-existing working provider ("textbelt") remains operational in both staging & production
    await expect(assertIntegrationAllowedToEnable("textbelt", "development")).resolves.toBeUndefined();
    await expect(assertIntegrationAllowedToEnable("textbelt", "production")).resolves.toBeUndefined();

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
    const enabledSettingBeforePause = await db.setting.findUnique({
      where: { key: settingKey("textbelt", "enabled") },
    });
    expect(enabledSettingBeforePause?.value).toBe("true");

    const intListRes = await getIntegrations(
      new NextRequest("http://localhost/api/v1/admin/integrations", {
        headers: { cookie: superAdmin.cookie },
      }),
    );
    expect(intListRes.status).toBe(200);
    const intListJson = await intListRes.json();
    const textbeltEntry = intListJson.data.integrations.find((i: { id: string }) => i.id === "textbelt");
    expect(textbeltEntry?.governance?.isExistingLegacy).toBe(true);

    // [Test 2] A NEW provider added to Integration Registry AFTER the frozen baseline CANNOT bypass approval!
    const postBaselineProvider: IntegrationDefinition = {
      id: "new-registry-vendor-ai",
      name: "New Registry Vendor AI",
      url: "https://new-vendor-ai.example.com",
      category: "AI & Agents",
      mode: "adapter",
      license: "Proprietary API",
      language: "REST",
      summary: "Post-baseline AI provider added to Integration Registry.",
      integrationNote: "Must NOT inherit isExistingService exemption.",
      fields: [{ key: "apiKey", label: "API Key", secret: true, required: true }],
    };
    const augmentedRegistry = [...INTEGRATIONS, postBaselineProvider];
    await syncExistingServiceInventory(true, augmentedRegistry);

    const discoveredRow = await db.serviceReview.findFirst({
      where: { serviceKey: "new-registry-vendor-ai" },
    });
    expect(discoveredRow).not.toBeNull();
    expect(discoveredRow?.isExistingService).toBe(false);
    expect(discoveredRow?.lifecycleState).toBe("proposed");
    expect(discoveredRow?.approvalStatus).toBe("draft");

    // Must fail closed in both staging and production until explicitly approved!
    await expect(
      assertIntegrationAllowedToEnable("new-registry-vendor-ai", "development", {
        registryEntries: augmentedRegistry,
      }),
    ).rejects.toThrow(/approval/i);
    await expect(
      assertIntegrationAllowedToEnable("new-registry-vendor-ai", "production", {
        registryEntries: augmentedRegistry,
      }),
    ).rejects.toThrow(/production approval/i);

    // Even if someone tampered with `isExistingService = true` in DB for a non-manifest key,
    // `assertIntegrationAllowedToEnable` still refuses baseline exemption via `isGenuineBaselineServiceKey`!
    await db.serviceReview.update({
      where: { id: discoveredRow!.id },
      data: { isExistingService: true },
    });
    await expect(
      assertIntegrationAllowedToEnable("new-registry-vendor-ai", "production", {
        registryEntries: augmentedRegistry,
      }),
    ).rejects.toThrow(/production approval/i);
    await db.serviceReview.update({
      where: { id: discoveredRow!.id },
      data: { isExistingService: false },
    });

    // [Test 3] Unknown provider and non-connectable/excluded providers fail closed
    await expect(assertIntegrationAllowedToEnable("unknown-phantom-service", "development")).rejects.toThrow(
      /no Service Review record/i,
    );
    await expect(assertIntegrationAllowedToEnable("unknown-phantom-service", "production")).rejects.toThrow(
      /no Service Review record/i,
    );
    await expect(assertIntegrationAllowedToEnable("", "production")).rejects.toThrow(/required/i);
    await expect(assertIntegrationAllowedToEnable("wifi-cracker", "development")).rejects.toThrow(
      /non-connectable/i,
    );

    const unknownHubPutRes = await updateIntegration(
      new NextRequest("http://localhost/api/v1/admin/integrations", {
        method: "PUT",
        headers: {
          cookie: superAdmin.cookie,
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: "unknown-phantom-service", enabled: true }),
      }),
    );
    expect(unknownHubPutRes.status).toBe(404);

    // Rejects secret values inside `requiredEnvVars`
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

    // Rejects manual proposal attempting to hijack an existing baseline `serviceKey` ("textbelt")
    const duplicateKeyRes = await proposeServiceReview(
      new NextRequest("http://localhost/api/v1/admin/service-reviews", {
        method: "POST",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          serviceName: "Textbelt Shadow Proposal",
          category: "sms_messaging",
          purpose: "Attempt to collide with baseline serviceKey.",
          integrationRegistryId: "textbelt",
        }),
      }),
    );
    expect(duplicateKeyRes.status).toBe(409);

    // [Test 4] Manually proposed paid + PII provider ("Acme Paid CRM") cannot bypass approval
    const createRes = await proposeServiceReview(
      new NextRequest("http://localhost/api/v1/admin/service-reviews", {
        method: "POST",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          serviceName: "Acme Paid CRM",
          vendorName: "Acme Corp",
          category: "partner_webhook",
          subcategory: "Enterprise Lead Sync",
          purpose: "Sync outbound student leads with Acme enterprise CRM.",
          featuresAffected: "CRM Pipeline",
          integrationType: "api",
          officialWebsiteUrl: "https://acme.example.com",
          docsUrl: "https://docs.acme.example.com",
          pricingModel: "paid",
          estimatedMonthlyCost: "$99/month",
          billingOwner: "Operations",
          paidAccountRequired: true,
          accountSignupRequired: true,
          legalTermsAcceptanceRequired: true,
          dataSentToVendor: "customer_student_pii",
          dataReceivedStored: "Lead sync status IDs in US-East",
          privacyDpaTermsSummary: "Signed GDPR + FERPA DPA addendum",
          securityReviewSummary: "TLS 1.3 + mutual HMAC webhook signatures",
          requiredEnvVars: "ACME_CRM_API_KEY, ACME_CRM_SIGNING_SECRET",
          environmentScope: "staging, production",
          fallbackDegradedMode: "Queue leads locally in SQLite/MariaDB until vendor recovers",
          disableDisconnectProcedure: "Disable connector in Service Review Center",
          rollbackRemovalPlan: "Remove ACME_CRM_API_KEY and pause sync job",
          ownerActionRequired: "Approve $99/mo invoice and sign DPA",
          conditions: "Rate limit to 500 req/min",
          integrationRegistryId: "acme-paid-crm",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).data;
    expect(created.isExistingService).toBe(false);
    expect(created.isExistingLegacy).toBe(false);
    expect(created.requiresOwnerAuthorization).toBe(true);

    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "development")).rejects.toThrow(/approval/i);
    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "production")).rejects.toThrow(/production approval/i);

    // Verify PUT /api/v1/admin/service-reviews/[id] persists all schema/API fields & preserves requiresOwnerAuthorization
    const updateRes = await updateServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${created.id}`, {
        method: "PUT",
        headers: { cookie: superAdmin.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          estimatedMonthlyCost: "$149/month",
          rollbackRemovalPlan: "Revert lead routing to internal CRM",
          conditions: "Strict PII minimization",
        }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(updateRes.status).toBe(200);
    const updatedDetail = (await updateRes.json()).data;
    expect(updatedDetail.estimatedMonthlyCost).toBe("$149/month");
    expect(updatedDetail.rollbackRemovalPlan).toBe("Revert lead routing to internal CRM");
    expect(updatedDetail.conditions).toBe("Strict PII minimization");
    expect(updatedDetail.requiresOwnerAuthorization).toBe(true);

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

    // [Test 7a] Requester (`superAdmin`) cannot self-approve -> 403 `self_approval_denied`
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

    // [Test 6] Paid / PII provider cannot be approved by unauthorized roles (`EXECUTIVE_ASSISTANT` or another `SUPER_ADMIN`)
    const execApproveRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${created.id}/decision`, {
        method: "POST",
        headers: { cookie: admin.cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "approve_production" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(execApproveRes.status).toBe(403);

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

    // [Test 5] `OWNER` approves ONLY for staging/sandbox (`approve_staging_only`) -> allowed in non-production, BLOCKED in production!
    const stagingApproveRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${created.id}/decision`, {
        method: "POST",
        headers: { cookie: soleOwner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve_staging_only",
          decisionNotes: "Approved for staging sandbox evaluation only.",
        }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(stagingApproveRes.status).toBe(200);
    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "development")).resolves.toBeUndefined();
    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "staging")).resolves.toBeUndefined();
    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "production")).rejects.toThrow(
      /production approval/i,
    );

    // `OWNER` approves for production -> allowed in production, with complete event history & actor attribution!
    const prodApproveRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${created.id}/decision`, {
        method: "POST",
        headers: { cookie: soleOwner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve_production",
          decisionNotes: "DPA signed and billing approved by Owner.",
        }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(prodApproveRes.status).toBe(200);
    await expect(assertIntegrationAllowedToEnable("acme-paid-crm", "production")).resolves.toBeUndefined();

    const detailRes = await getServiceReviewDetail(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${created.id}`, {
        headers: { cookie: soleOwner.cookie },
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(detailRes.status).toBe(200);
    const detailData = (await detailRes.json()).data;
    expect(detailData.requestedByUserId).toBe(superAdmin.user.id);
    expect(detailData.requestedByName).toBe(superAdmin.user.name);
    expect(detailData.approverUserId).toBe(soleOwner.user.id);
    expect(detailData.ownerDecisionByUserId).toBe(soleOwner.user.id);
    expect(detailData.approvedByName).toBe(soleOwner.user.name);
    expect(detailData.events.length).toBeGreaterThanOrEqual(4);
    expect(detailData.events[0].actorRole).toBe("OWNER");
    expect(detailData.events[0].actorName).toBe(soleOwner.user.name);

    // [Test 7b] Sole-OWNER exception: allowed when only 1 active OWNER exists AND override + justification provided;
    // blocked without override, and blocked even WITH override once a 2nd active OWNER exists!
    const ownerSelfPropRes = await proposeServiceReview(
      new NextRequest("http://localhost/api/v1/admin/service-reviews", {
        method: "POST",
        headers: { cookie: soleOwner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          serviceName: "Owner Direct Free Webhook",
          category: "partner_webhook",
          purpose: "Testing sole-OWNER audited self-approval exception.",
          pricingModel: "free",
          integrationRegistryId: "owner-direct-webhook",
        }),
      }),
    );
    expect(ownerSelfPropRes.status).toBe(201);
    const ownerSelfProp = (await ownerSelfPropRes.json()).data;

    // Without ownerSelfApprovalOverride -> denied even for sole OWNER
    const ownerNoOverrideRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${ownerSelfProp.id}/decision`, {
        method: "POST",
        headers: { cookie: soleOwner.cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "approve_free_only" }),
      }),
      { params: Promise.resolve({ id: ownerSelfProp.id }) },
    );
    expect(ownerNoOverrideRes.status).toBe(403);
    expect((await ownerNoOverrideRes.json()).errors).toContain("self_approval_denied");

    // With sole active OWNER + explicit override + >=10-char audit note -> succeeds
    const ownerWithOverrideRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${ownerSelfProp.id}/decision`, {
        method: "POST",
        headers: { cookie: soleOwner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve_free_only",
          ownerSelfApprovalOverride: true,
          decisionNotes: "Sole active OWNER deployment — audited override approved.",
        }),
      }),
      { params: Promise.resolve({ id: ownerSelfProp.id }) },
    );
    expect(ownerWithOverrideRes.status).toBe(200);

    // Add a 2nd active OWNER -> sole-OWNER self-approval override is NOW DENIED!
    const secondOwner = await makeActor("OWNER", "sr-owner-second");
    const multiOwnerPropRes = await proposeServiceReview(
      new NextRequest("http://localhost/api/v1/admin/service-reviews", {
        method: "POST",
        headers: { cookie: soleOwner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          serviceName: "Multi-Owner Self-Approval Attempt",
          category: "partner_webhook",
          purpose: "Must require second Owner when multiple active Owners exist.",
          pricingModel: "free",
          integrationRegistryId: "multi-owner-webhook",
        }),
      }),
    );
    const multiOwnerProp = (await multiOwnerPropRes.json()).data;
    const blockedMultiOwnerSelfRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${multiOwnerProp.id}/decision`, {
        method: "POST",
        headers: { cookie: soleOwner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve_free_only",
          ownerSelfApprovalOverride: true,
          decisionNotes: "Attempting self-approval despite a second active OWNER existing.",
        }),
      }),
      { params: Promise.resolve({ id: multiOwnerProp.id }) },
    );
    expect(blockedMultiOwnerSelfRes.status).toBe(403);
    expect((await blockedMultiOwnerSelfRes.json()).errors).toContain("self_approval_denied");

    // Independent second OWNER CAN approve it cleanly
    const secondOwnerApproveRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${multiOwnerProp.id}/decision`, {
        method: "POST",
        headers: { cookie: secondOwner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve_free_only",
          decisionNotes: "Reviewed and approved by independent second Owner.",
        }),
      }),
      { params: Promise.resolve({ id: multiOwnerProp.id }) },
    );
    expect(secondOwnerApproveRes.status).toBe(200);

    // [Test 8] Rejected and suspended providers remain blocked & auto-disable Integration Hub `Setting` + block `/test`
    const rejectRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${discoveredRow!.id}/decision`, {
        method: "POST",
        headers: { cookie: soleOwner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "reject",
          decisionNotes: "Rejected due to unacceptable vendor data retention terms.",
        }),
      }),
      { params: Promise.resolve({ id: discoveredRow!.id }) },
    );
    expect(rejectRes.status).toBe(200);
    await expect(
      assertIntegrationAllowedToEnable("new-registry-vendor-ai", "development", {
        registryEntries: augmentedRegistry,
      }),
    ).rejects.toThrow(/rejected/i);

    const pauseLegacyTextbelt = await db.serviceReview.findFirst({ where: { serviceKey: "textbelt" } });
    expect(pauseLegacyTextbelt).not.toBeNull();
    const pauseRes = await decideServiceReviewRoute(
      new NextRequest(`http://localhost/api/v1/admin/service-reviews/${pauseLegacyTextbelt!.id}/decision`, {
        method: "POST",
        headers: { cookie: soleOwner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "emergency_pause",
          decisionNotes: "Temporary emergency pause drill.",
        }),
      }),
      { params: Promise.resolve({ id: pauseLegacyTextbelt!.id }) },
    );
    expect(pauseRes.status).toBe(200);
    await expect(assertIntegrationAllowedToEnable("textbelt", "development")).rejects.toThrow(/suspended/i);
    await expect(assertIntegrationAllowedToEnable("textbelt", "production")).rejects.toThrow(/suspended/i);

    // Integration Hub `Setting` `integration:textbelt:enabled` was automatically flipped to "false"
    const enabledSettingAfterPause = await db.setting.findUnique({
      where: { key: settingKey("textbelt", "enabled") },
    });
    expect(enabledSettingAfterPause?.value).toBe("false");

    // Live connection test route refuses to contact external vendor when suspended
    const blockedTestRes = await testIntegrationRoute(
      new NextRequest("http://localhost/api/v1/admin/integrations/textbelt/test", {
        method: "POST",
        headers: {
          cookie: superAdmin.cookie,
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: "textbelt" }) },
    );
    expect(blockedTestRes.status).toBe(403);

    // [Test 9] Baseline synchronization is idempotent (`created: 0`) and NEVER reclassifies new providers as `isExistingService: true`
    const syncRes = await syncServiceReviewsRoute(
      new NextRequest("http://localhost/api/v1/admin/service-reviews/sync", {
        method: "POST",
        headers: { cookie: superAdmin.cookie },
      }),
    );
    expect(syncRes.status).toBe(200);
    const syncBody = await syncRes.json();
    expect(syncBody.data.created).toBe(0);

    const repeatAugmentedSync = await syncExistingServiceInventory(true, augmentedRegistry);
    expect(repeatAugmentedSync.created).toBe(0);

    const afterSyncNewRegistry = await db.serviceReview.findUnique({ where: { id: discoveredRow!.id } });
    const afterSyncManual = await db.serviceReview.findUnique({ where: { id: created.id } });
    expect(afterSyncNewRegistry?.isExistingService).toBe(false);
    expect(afterSyncNewRegistry?.approvalStatus).toBe("rejected");
    expect(afterSyncManual?.isExistingService).toBe(false);
    expect(afterSyncManual?.approvalStatus).toBe("approved_production");

    // Formula-safe CSV export succeeds for authorized roles
    const csvRes = await exportServiceReviewsCsv(
      new NextRequest("http://localhost/api/v1/admin/service-reviews/export", {
        headers: { cookie: soleOwner.cookie },
      }),
    );
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain("Acme Paid CRM");
    expect(csvText).toContain("approved_production");
  });

  it("protects email-worker /queue and /send endpoints independently against pathological inputs", async () => {
    const internalKey = "d".repeat(64);
    const redosVector = "!@!." + "!.".repeat(50_000);
    expect(redosVector.length).toBeGreaterThan(MAX_RAW_EMAIL_INPUT_LENGTH);

    // Deterministic proof that the length guard runs before any per-character
    // scan: an oversized input must be rejected with zero character reads.
    // A wall-clock bound was previously used here, but it measured CI
    // contention rather than the guard (it failed at 215 ms on a loaded
    // runner while the guard itself is O(1)).
    const charCodeAtSpy = vi.spyOn(String.prototype, "charCodeAt");
    let guardResult: ReturnType<typeof validateBoundedEmailAddress>;
    let scannedCharacters: number;
    try {
      guardResult = validateBoundedEmailAddress(redosVector);
    } finally {
      scannedCharacters = charCodeAtSpy.mock.calls.length;
      charCodeAtSpy.mockRestore();
    }
    expect(guardResult).toEqual({ valid: false, reason: "exceeds_max_length" });
    expect(scannedCharacters).toBe(0);

    // Correctness for legitimate input is unchanged by the guard.
    expect(validateBoundedEmailAddress("student.applicant+2026@sub.university.edu")).toEqual({
      valid: true,
      email: "student.applicant+2026@sub.university.edu",
    });

    const queueBadRes = await emailWorkerRouter(
      new Request("http://127.0.0.1:3002/queue", {
        method: "POST",
        headers: {
          "x-internal-service-secret": internalKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ recipient: redosVector, subject: "Test" }),
      }),
    );
    const sendBadRes = await emailWorkerRouter(
      new Request("http://127.0.0.1:3002/send", {
        method: "POST",
        headers: {
          "x-internal-service-secret": internalKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ to: redosVector, subject: "Test", text: "Hi" }),
      }),
    );

    expect(queueBadRes.status).toBe(422);
    expect(sendBadRes.status).toBe(422);

    const malformedPathRes = await emailWorkerRouter(
      new Request("http://127.0.0.1:3002/retry/%E0%A4%A", {
        method: "POST",
        headers: { "x-internal-service-secret": internalKey },
      }),
    );
    expect(malformedPathRes.status).toBe(400);
  });
});
