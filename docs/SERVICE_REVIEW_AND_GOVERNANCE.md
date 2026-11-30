# Service Review & Approval Center

The **Service Review & Approval Center** (`/admin/service-reviews`, API `/api/v1/admin/service-reviews/**`, domain `src/lib/service-reviews/`) provides centralized governance for all external services, APIs, AI providers, messaging gateways, storage, infrastructure dependencies, and outbound connectors.

## Core Governance Guarantees

1. **Audited Frozen Baseline Manifest (`src/lib/service-reviews/baseline-manifest.ts`):**
   - Pre-existing services are identified strictly via the frozen, versioned manifest (`BASELINE_INVENTORY_MANIFEST_VERSION = "2026-11-30.v1"`, pinned to pre-governance commit `c12d4bb190a795d3a33378d9b18bf68cb0fc0192`): **5** core built-in infrastructure transports (`FROZEN_BASELINE_CORE_SERVICE_KEYS`) and **43** connectable Integration Registry providers (`FROZEN_BASELINE_INTEGRATION_IDS`).
   - Existing working services in this manifest receive `isExistingService: true` and `lifecycleState: "existing_legacy_unreviewed"` and **continue operating without disruption** unless an authorized `SUPER_ADMIN` or `OWNER` explicitly rejects, suspends, or retires them.
   - A service is **never** treated as baseline-exempt merely because it appears in `src/lib/integrations/registry.ts`. Any provider newly added to `INTEGRATIONS` after the baseline manifest was frozen is discovered with `isExistingService: false` and `lifecycleState: "proposed"` and **cannot bypass** the new-service approval gate.
   - `syncExistingServiceInventory()` is idempotent and never reclassifies `isExistingService: false` records as `true`.
2. **Mandatory Prior Approval & Environment Separation:**
   - Unknown integration IDs and non-connectable registry entries fail closed (`403`).
   - Non-baseline services (`isExistingService: false` or outside the frozen baseline manifest) require:
     - **Staging / non-production:** `approved_free_only`, `approved_staging_only`, `approved_production`, or `approved_with_conditions`.
     - **Production (`NODE_ENV === "production"`):** `approved_free_only`, `approved_production`, or `approved_with_conditions` (`approved_staging_only` remains blocked in production with `403 production_approval_required`).
   - Any service in `rejected`, `suspended`, or `retired` approval status (or `paused_disabled` / `retired_disconnected` lifecycle state) is blocked across all environments, and emergency pause / suspend / retire automatically sets `integration:<serviceKey>:enabled = "false"` in `Setting`.
3. **Anti-Self-Approval & Sole-OWNER Exception:**
   - A requester cannot approve their own service proposal (`403 self_approval_denied`).
   - A narrow, audited `ownerSelfApprovalOverride` exception applies **only** when the actor has role `OWNER`, **no other active `OWNER` user exists in the database** (`activeOwnerCount <= 1`), `ownerSelfApprovalOverride: true` is passed, and `decisionNotes` contains a justification of at least 10 characters. When two or more active `OWNER` accounts exist, independent `OWNER` review is mandatory.
4. **Explicit Owner Gate:**
   - Services involving paid billing (`paidAccountRequired` or `pricingModel === "paid"`), new vendor account registration (`accountSignupRequired`), legal/DPA terms (`legalTermsAcceptanceRequired`), or `customer_student_pii` / `sensitive` data transfers automatically set `requiresOwnerAuthorization = true` and require an actor with `role === "OWNER"` (`403 owner_authorization_required` for all non-`OWNER` roles, including `SUPER_ADMIN`).
5. **Secret-Free Metadata:**
   - `requiredEnvVars` (`ServiceReview.authRequirements`) accepts uppercase environment variable names only via `validateEnvVarNamesOnly()`; `=` assignments, colons, and credential/token patterns are rejected at validation time.

## Canonical Prisma Schema & API Contract

Both `prisma/schema.prisma` (SQLite/LibSQL) and `prisma/schema.mysql.prisma` (MariaDB/MySQL) define identical `ServiceReview` (50 columns) and `ServiceReviewEvent` (12 columns) models:

### `ServiceReview` Columns & Serialized API Aliases

| Canonical Prisma Column | Type | Serialized API Alias / Notes |
|---|---|---|
| `id` | `String @id @default(cuid())` | `id` |
| `slug` | `String @unique` | `slug` |
| `serviceKey` | `String?` | `serviceKey` and `integrationRegistryId` (unique per active integration key) |
| `serviceName` | `String` | `serviceName` |
| `officialWebsite` | `String` | `officialWebsite` and `officialWebsiteUrl` |
| `docsUrl` | `String?` | `docsUrl` |
| `providerIdentity` | `String` | `providerIdentity` and `vendorName` |
| `providerOwnership` | `String` | `providerOwnership` and fallback `subcategory` |
| `isExistingService` | `Boolean @default(false)` | `isExistingService`; `isExistingLegacy` requires both `isExistingService` and membership in `baseline-manifest.ts` |
| `category` | `String` | `category` (`SERVICE_REVIEW_CATEGORIES`, 10 values) |
| `intendedUse` | `String` | `intendedUse` and `purpose` |
| `capabilities` | `String` | `capabilities` and `featuresAffected` |
| `limitations` | `String` | `limitations` |
| `licenseTerms` | `String` | `licenseTerms` |
| `commercialUseAllowed` | `Boolean @default(true)` | `commercialUseAllowed` |
| `pricingSummary` | `String` | `pricingSummary` and `pricingModel` (`PRICING_MODELS`, 6 values) |
| `usageLimits` | `String` | `usageLimits` and fallback `estimatedMonthlyCost` |
| `freeTierRestrictions` | `String` | `freeTierRestrictions` and fallback `conditions` |
| `pricingEvidenceDate` | `DateTime?` | `pricingEvidenceDate` |
| `isPricingEstimate` | `Boolean @default(false)` | `isPricingEstimate` |
| `dataProcessed` | `String` | `dataProcessed` and `dataSentToVendor` (`DATA_CLASSIFICATIONS`, 6 values) |
| `dataLocationResidency` | `String` | `dataLocationResidency` and `dataReceivedStored` |
| `subprocessors` | `String` | `subprocessors` |
| `privacyRetentionTerms` | `String` | `privacyRetentionTerms` and `privacyDpaTermsSummary` |
| `securityArchitecture` | `String` | `securityArchitecture` and `securityReviewSummary` |
| `authRequirements` | `String` | `authRequirements` and `requiredEnvVars` (env variable names only) |
| `webhookApiSecurity` | `String` | `webhookApiSecurity` |
| `technicalCompatibility` | `String` | `technicalCompatibility` and `integrationType` (`INTEGRATION_TYPES`, 9 values) |
| `reliabilityRequirements` | `String` | `reliabilityRequirements` and `fallbackDegradedMode` |
| `vendorApprovalRequirements` | `String` | `vendorApprovalRequirements` and `ownerActionRequired` |
| `lockInRisk` | `String @default("low")` | `lockInRisk` |
| `exitMigrationPlan` | `String` | `exitMigrationPlan` and `disableDisconnectProcedure` |
| `selfHostedAlternatives` | `String` | `selfHostedAlternatives` and `rollbackRemovalPlan` |
| `recommendedDecision` | `String` | `recommendedDecision` |
| `missingEvidence` | `String?` | `missingEvidence` |
| `evidenceSummary` | `String` | `evidenceSummary` |
| `evidenceUrls` | `String?` | Structured JSON metadata envelope (`ServiceReviewMetadataEnvelope`) |
| `riskLevel` | `String @default("medium")` | `riskLevel` (`low`, `medium`, `high`, `critical`) |
| `approvalStatus` | `String` | `approvalStatus` (`APPROVAL_STATUSES`, 10 values) |
| `lifecycleState` | `String` | `lifecycleState` (`LIFECYCLE_STATES`, 16 values) |
| `requiresOwnerAuthorization` | `Boolean @default(true)` | `requiresOwnerAuthorization` |
| `credentialsConfigured` | `Boolean @default(false)` | `credentialsConfigured` |
| `sandboxTestedAt` / `sandboxTestEvidence` | `DateTime?` / `String?` | Sandbox verification metadata |
| `productionVerifiedAt` / `productionVerificationEvidence` | `DateTime?` / `String?` | Production verification metadata |
| `requestedByUserId` / `requestedByType` | `String?` / `String` | Requester attribution (`requestedByName`, `requestedByEmail`) |
| `reviewerUserId` / `reviewDate` | `String?` / `DateTime?` | Reviewer attribution (`reviewedByName`, `reviewedByEmail`, `reviewedAt`) |
| `approverUserId` | `String?` | Approver attribution (`approvedByName`, `approvedByEmail`) |
| `ownerDecisionByUserId` / `ownerDecisionAt` / `ownerDecisionNotes` | `String?` / `DateTime?` / `String?` | Owner decision attribution (`approvedAt`, `decisionNotes`) |
| `nextReviewDueAt` | `DateTime?` | `nextReviewDate` |
| `createdAt` / `updatedAt` | `DateTime` | Record timestamps |

### `ServiceReviewEvent` Columns

`id`, `serviceReviewId` (FK -> `ServiceReview.id` `ON DELETE CASCADE`), `actorUserId`, `actorRole`, `actorType`, `action`, `fromLifecycle`, `toLifecycle`, `fromApprovalStatus`, `toApprovalStatus`, `notes`, `evidenceSnapshot` (stores JSON actor attribution and override attestation), `createdAt`.

## Supported Categories (10), Approval Statuses (10), & Lifecycle States (16)

- **Categories:** `ai_provider`, `email_newsletter`, `sms_messaging`, `social_oauth`, `analytics_seo`, `storage_cdn`, `database_infra`, `auth_security`, `payment_billing`, `partner_webhook`.
- **Approval statuses:** `draft`, `pending_review`, `needs_owner_info`, `approved_free_only`, `approved_staging_only`, `approved_production`, `approved_with_conditions`, `rejected`, `suspended`, `retired`.
- **Lifecycle states:** `existing_legacy_unreviewed`, `existing_under_review`, `proposed`, `under_security_review`, `awaiting_super_admin_approval`, `approved_not_configured`, `configured_staging`, `tested_staging`, `approved_for_production`, `configured_production`, `active`, `degraded`, `paused_disabled`, `key_rotation_due`, `renewal_due`, `retired_disconnected`.

## Migration Ordering & Safe Recovery (`20261203000000_service_review_and_governance`)

- **Sequential Ordering Rationale:** Pre-existing migrations on `main` already used sequential synthetic timestamps through `20261201000000_admin_sessions` and `20261202000000_first_party_community_comment_centers`. Naming this migration `20261203000000_service_review_and_governance` ensures strict lexicographical tail ordering in `_prisma_migrations` for both `prisma/migrations/sqlite/` (23rd migration) and `prisma/migrations/mysql/` (20th migration) without reordering or skipping prior migrations.
- **Additive Non-Destructive Scope:** Adds `User.sessionVersion` (`INTEGER NOT NULL DEFAULT 1`) and `User.passwordChangedAt` (`DATETIME NULL`), plus new tables `OutboundEmailJob`, `ServiceReview`, and `ServiceReviewEvent`. No existing tables, columns, or rows are dropped, truncated, or rewritten.
- **Pre-Migration Backup & Rollback Strategy:** Always create and verify a database snapshot prior to running `prisma migrate deploy` (SQLite file snapshot via `scripts/backup-db.ts` or MariaDB logical backup via `mariadb-dump`). Because the migration is strictly additive, an older application revision remains compatible with the added nullable/defaulted `User` columns, or operators can restore the verified pre-migration snapshot during an authorized maintenance window without executing destructive DDL.
