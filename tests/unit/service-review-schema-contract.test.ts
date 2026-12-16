import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { INTEGRATIONS, isConnectable } from "@/lib/integrations/registry";
import {
  BASELINE_INVENTORY_MANIFEST_VERSION,
  BASELINE_SOURCE_COMMIT,
  FROZEN_BASELINE_CORE_SERVICE_KEYS,
  FROZEN_BASELINE_INTEGRATION_IDS,
  isGenuineBaselineIntegrationId,
  isGenuineBaselineServiceKey,
} from "@/lib/service-reviews/baseline-manifest";
import { serializeServiceReview } from "@/lib/service-reviews/service";

function extractModelColumns(schemaSource: string, modelName: string): string[] {
  const start = schemaSource.indexOf(`model ${modelName} {`);
  expect(start).toBeGreaterThan(-1);
  const block = schemaSource.slice(start, schemaSource.indexOf("\n}", start));
  const cols: string[] = [];
  for (const rawLine of block.split("\n").slice(1)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//") || line.startsWith("@@")) continue;
    const [name, typeToken] = line.split(/\s+/);
    // Exclude relation arrays / object navigation fields
    if (typeToken.endsWith("[]") || typeToken === "ServiceReview") continue;
    cols.push(name);
  }
  return cols;
}

function extractMigrationTableColumns(sqlSource: string, tableName: string): string[] {
  const escaped = tableName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headerRe = new RegExp(`CREATE TABLE ["\`]${escaped}["\`]\\s*\\(([\\s\\S]*?)\\n\\)`);
  const match = sqlSource.match(headerRe);
  expect(match).not.toBeNull();
  const cols: string[] = [];
  for (const rawLine of match![1].split("\n")) {
    const line = rawLine.trim();
    if (
      !line ||
      line.startsWith("--") ||
      line.startsWith("CONSTRAINT ") ||
      line.startsWith("UNIQUE INDEX ") ||
      line.startsWith("INDEX ") ||
      line.startsWith("PRIMARY KEY ")
    ) {
      continue;
    }
    const colMatch = line.match(/^["`]([^"`]+)["`]\s+/);
    if (colMatch) cols.push(colMatch[1]);
  }
  return cols;
}

describe("Sections 3 & 4 — Canonical ServiceReview Schema, Migration Ordering, & Baseline Manifest Contract", () => {
  const root = process.cwd();
  const sqliteSchema = readFileSync(resolve(root, "prisma/schema.prisma"), "utf8");
  const mysqlSchema = readFileSync(resolve(root, "prisma/schema.mysql.prisma"), "utf8");
  const sqliteMigration = readFileSync(
    resolve(root, "prisma/migrations/sqlite/20261203000000_service_review_and_governance/migration.sql"),
    "utf8",
  );
  const mysqlMigration = readFileSync(
    resolve(root, "prisma/migrations/mysql/20261203000000_service_review_and_governance/migration.sql"),
    "utf8",
  );

  it("maintains exact column-for-column parity across SQLite schema, MySQL schema, and both additive migrations", () => {
    const expectedServiceReviewColumns = [
      "id",
      "slug",
      "serviceKey",
      "serviceName",
      "officialWebsite",
      "docsUrl",
      "providerIdentity",
      "providerOwnership",
      "isExistingService",
      "category",
      "intendedUse",
      "capabilities",
      "limitations",
      "licenseTerms",
      "commercialUseAllowed",
      "pricingSummary",
      "usageLimits",
      "freeTierRestrictions",
      "pricingEvidenceDate",
      "isPricingEstimate",
      "dataProcessed",
      "dataLocationResidency",
      "subprocessors",
      "privacyRetentionTerms",
      "securityArchitecture",
      "authRequirements",
      "webhookApiSecurity",
      "technicalCompatibility",
      "reliabilityRequirements",
      "vendorApprovalRequirements",
      "lockInRisk",
      "exitMigrationPlan",
      "selfHostedAlternatives",
      "recommendedDecision",
      "missingEvidence",
      "evidenceSummary",
      "evidenceUrls",
      "riskLevel",
      "approvalStatus",
      "lifecycleState",
      "requiresOwnerAuthorization",
      "credentialsConfigured",
      "sandboxTestedAt",
      "sandboxTestEvidence",
      "productionVerifiedAt",
      "productionVerificationEvidence",
      "requestedByUserId",
      "requestedByType",
      "reviewerUserId",
      "reviewDate",
      "approverUserId",
      "ownerDecisionByUserId",
      "ownerDecisionAt",
      "ownerDecisionNotes",
      "nextReviewDueAt",
      "createdAt",
      "updatedAt",
    ];
    expect(expectedServiceReviewColumns).toHaveLength(57);

    const expectedEventColumns = [
      "id",
      "serviceReviewId",
      "actorUserId",
      "actorRole",
      "actorType",
      "action",
      "fromLifecycle",
      "toLifecycle",
      "fromApprovalStatus",
      "toApprovalStatus",
      "notes",
      "evidenceSnapshot",
      "createdAt",
    ];
    expect(expectedEventColumns).toHaveLength(13);

    expect(extractModelColumns(sqliteSchema, "ServiceReview")).toEqual(expectedServiceReviewColumns);
    expect(extractModelColumns(mysqlSchema, "ServiceReview")).toEqual(expectedServiceReviewColumns);
    expect(extractMigrationTableColumns(sqliteMigration, "ServiceReview")).toEqual(expectedServiceReviewColumns);
    expect(extractMigrationTableColumns(mysqlMigration, "ServiceReview")).toEqual(expectedServiceReviewColumns);

    expect(extractModelColumns(sqliteSchema, "ServiceReviewEvent")).toEqual(expectedEventColumns);
    expect(extractModelColumns(mysqlSchema, "ServiceReviewEvent")).toEqual(expectedEventColumns);
    expect(extractMigrationTableColumns(sqliteMigration, "ServiceReviewEvent")).toEqual(expectedEventColumns);
    expect(extractMigrationTableColumns(mysqlMigration, "ServiceReviewEvent")).toEqual(expectedEventColumns);
  });

  it("preserves monotonic migration sequence ordering and strictly additive non-destructive SQL in both SQLite and MySQL", () => {
    for (const engine of ["sqlite", "mysql"] as const) {
      const entries = readdirSync(resolve(root, `prisma/migrations/${engine}`), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);

      const sorted = [...entries].sort();
      expect(entries.sort()).toEqual(sorted);
      expect(sorted[0]).toBe("00000000000000_initial");
<<<<<<< HEAD

      // Critical migrations must exist in monotonic order (positions may advance as new migrations land).
      const required = [
=======
      const milestoneOrder = [
>>>>>>> origin/main
        "20261201000000_admin_sessions",
        "20261202000000_first_party_community_comment_centers",
        "20261203000000_service_review_and_governance",
        "20261206000000_family_page",
        "20261207000000_journal_visibility_and_covers",
        "20261208000000_project_case_study_fields",
<<<<<<< HEAD
        "20261212210000_public_ai_chat_conversations",
        "20261212213000_admin_mfa_totp",
      ];
      let lastIdx = -1;
      for (const name of required) {
        const idx = sorted.indexOf(name);
        expect(idx, `missing migration ${name}`).toBeGreaterThan(-1);
        expect(idx, `migration out of order: ${name}`).toBeGreaterThan(lastIdx);
        lastIdx = idx;
=======
      ];
      const milestoneIndexes = milestoneOrder.map((name) => sorted.indexOf(name));
      expect(milestoneIndexes.every((idx) => idx > 0)).toBe(true);
      for (let i = 1; i < milestoneIndexes.length; i++) {
        expect(milestoneIndexes[i]).toBeGreaterThan(milestoneIndexes[i - 1]);
>>>>>>> origin/main
      }

      // Verify monotonic numeric prefix across all migrations
      let prevPrefix = BigInt(-1);
      for (const dirName of sorted) {
        const prefix = BigInt(dirName.split("_")[0]);
        expect(prefix > prevPrefix).toBe(true);
        prevPrefix = prefix;
      }
    }

    // Confirm zero destructive DDL in governance migrations
    for (const sql of [sqliteMigration, mysqlMigration]) {
      expect(sql).not.toMatch(/\bDROP\s+(?:TABLE|COLUMN|INDEX)\b/i);
      expect(sql).not.toMatch(/\bTRUNCATE\b/i);
      expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    }
  });

  it("locks the frozen baseline manifest to exact pre-governance providers and rejects unknown/post-baseline IDs", () => {
    expect(BASELINE_INVENTORY_MANIFEST_VERSION).toBe("2026-11-30.v1");
    expect(BASELINE_SOURCE_COMMIT).toBe("c12d4bb190a795d3a33378d9b18bf68cb0fc0192");
    expect(FROZEN_BASELINE_CORE_SERVICE_KEYS).toHaveLength(5);
    expect(FROZEN_BASELINE_INTEGRATION_IDS).toHaveLength(43);

    const currentConnectableIds = INTEGRATIONS.filter((i) => isConnectable(i.mode)).map((i) => i.id);
    expect(currentConnectableIds).toEqual([...FROZEN_BASELINE_INTEGRATION_IDS]);

    expect(isGenuineBaselineIntegrationId("textbelt")).toBe(true);
    expect(isGenuineBaselineServiceKey("core-sqlite-libsql")).toBe(true);
    expect(isGenuineBaselineIntegrationId("wifi-cracker")).toBe(false);
    expect(isGenuineBaselineIntegrationId("future-unreviewed-provider")).toBe(false);
    expect(isGenuineBaselineServiceKey(null)).toBe(false);
  });

  it("maps canonical ServiceReview & ServiceReviewEvent records to serialized API projection fields accurately", () => {
    const now = new Date("2026-11-30T12:00:00.000Z");
    const serialized = serializeServiceReview({
      id: "sr_1",
      slug: "acme-analytics",
      serviceKey: "acme-analytics",
      serviceName: "Acme Analytics",
      officialWebsite: "https://acme.example.com",
      docsUrl: "https://acme.example.com/docs",
      providerIdentity: "Acme Inc.",
      providerOwnership: "Product Analytics",
      isExistingService: false,
      category: "analytics_seo",
      intendedUse: "Measure conversion funnels",
      capabilities: "Landing pages",
      limitations: "10k events/mo",
      licenseTerms: "Standard API terms",
      commercialUseAllowed: true,
      pricingSummary: "free_tier",
      usageLimits: "$0/mo",
      freeTierRestrictions: "No raw PII allowed",
      pricingEvidenceDate: null,
      isPricingEstimate: false,
      dataProcessed: "operational",
      dataLocationResidency: "EU-Central",
      subprocessors: "Acme Inc.",
      privacyRetentionTerms: "30-day rolling window",
      securityArchitecture: "HTTPS + scoped write key",
      authRequirements: "ACME_ANALYTICS_KEY",
      webhookApiSecurity: "HMAC-SHA256",
      technicalCompatibility: "sdk",
      reliabilityRequirements: "Drop events silently if offline",
      vendorApprovalRequirements: "None",
      lockInRisk: "low",
      exitMigrationPlan: "Unset ACME_ANALYTICS_KEY",
      selfHostedAlternatives: "Internal SQLite analytics",
      recommendedDecision: "approved_free_only",
      missingEvidence: null,
      evidenceSummary: "Reviewed by security",
      evidenceUrls: JSON.stringify({
        subcategory: "Product Analytics",
        integrationType: "sdk",
        pricingModel: "free_tier",
        paidAccountRequired: false,
        accountSignupRequired: true,
        legalTermsAcceptanceRequired: false,
        environmentScope: "staging, production",
        requestedByName: "Alice Admin",
        requestedByEmail: "alice@example.invalid",
        reviewedByName: "Bob Owner",
        reviewedByEmail: "bob@example.invalid",
        approvedByName: "Bob Owner",
        approvedByEmail: "bob@example.invalid",
        origin: "new_proposal",
      }),
      riskLevel: "low",
      approvalStatus: "approved_free_only",
      lifecycleState: "approved_not_configured",
      requiresOwnerAuthorization: true,
      credentialsConfigured: false,
      sandboxTestedAt: null,
      sandboxTestEvidence: null,
      productionVerifiedAt: null,
      productionVerificationEvidence: null,
      requestedByUserId: "user_alice",
      requestedByType: "human",
      reviewerUserId: "user_bob",
      reviewDate: now,
      approverUserId: "user_bob",
      ownerDecisionByUserId: "user_bob",
      ownerDecisionAt: now,
      ownerDecisionNotes: "Approved under free tier with zero PII.",
      nextReviewDueAt: now,
      createdAt: now,
      updatedAt: now,
      events: [
        {
          id: "ev_1",
          serviceReviewId: "sr_1",
          actorUserId: "user_bob",
          actorRole: "OWNER",
          actorType: "human",
          action: "approve_free_only",
          fromLifecycle: "awaiting_super_admin_approval",
          toLifecycle: "approved_not_configured",
          fromApprovalStatus: "pending_review",
          toApprovalStatus: "approved_free_only",
          notes: "Approved under free tier with zero PII.",
          evidenceSnapshot: JSON.stringify({
            actorName: "Bob Owner",
            actorEmail: "bob@example.invalid",
          }),
          createdAt: now,
        },
      ],
    });

    expect(serialized.vendorName).toBe("Acme Inc.");
    expect(serialized.purpose).toBe("Measure conversion funnels");
    expect(serialized.featuresAffected).toBe("Landing pages");
    expect(serialized.integrationType).toBe("sdk");
    expect(serialized.officialWebsiteUrl).toBe("https://acme.example.com");
    expect(serialized.pricingModel).toBe("free_tier");
    expect(serialized.dataSentToVendor).toBe("operational");
    expect(serialized.requiredEnvVars).toBe("ACME_ANALYTICS_KEY");
    expect(serialized.isExistingLegacy).toBe(false);
    expect(serialized.requestedByName).toBe("Alice Admin");
    expect(serialized.approvedByName).toBe("Bob Owner");
    expect(serialized.events?.[0]).toMatchObject({
      actorUserId: "user_bob",
      actorName: "Bob Owner",
      actorEmail: "bob@example.invalid",
      actorRole: "OWNER",
      action: "approve_free_only",
      toStatus: "approved_free_only",
    });
  });
});
