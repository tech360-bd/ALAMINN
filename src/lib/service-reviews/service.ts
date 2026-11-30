/**
 * Service Review & Approval Center — Core Domain Logic (Section 5).
 *
 * Uses the canonical Prisma `ServiceReview` and `ServiceReviewEvent` models
 * and enforces:
 * 1. Non-blocking baseline inventory (`isExistingService: true`) for existing
 *    codebase integrations so zero active integrations are broken.
 * 2. Mandatory prior approval gate for newly proposed external services
 *    (`isExistingService: false`).
 * 3. `OWNER` authorization gate (`requiresOwnerAuthorization: true`) for paid
 *    services, vendor account signup/legal terms, or customer/student PII.
 * 4. Anti-self-approval (`requestedByUserId === actor.userId` blocked unless
 *    sole `OWNER` explicitly attests `ownerSelfApprovalOverride` + audit note).
 */
import type { ServiceReview, ServiceReviewEvent } from "@prisma/client";
import { db } from "@/lib/db";
import { hasPermission, type UserRole } from "@/lib/rbac";
import { INTEGRATIONS, isConnectable, type IntegrationCategory } from "@/lib/integrations/registry";
import {
  PRODUCTION_ALLOWED_STATUSES,
  STAGING_ALLOWED_STATUSES,
  validateEnvVarNamesOnly,
  type ApprovalStatus,
  type LifecycleState,
  type ServiceReviewCategory,
} from "./constants";

export interface ReviewActor {
  userId: string;
  name: string;
  email: string;
  role: string;
}

export class ServiceReviewGateError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(message: string, code: string, status = 403) {
    super(message);
    this.name = "ServiceReviewGateError";
    this.code = code;
    this.status = status;
  }
}

function slugifyService(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

function mapRegistryCategory(cat: IntegrationCategory): ServiceReviewCategory {
  switch (cat) {
    case "AI & Agents":
    case "AI OS & Automation":
      return "ai_provider";
    case "Messaging & SMS":
      return "sms_messaging";
    case "Social Publishing":
      return "social_oauth";
    case "SEO & Growth":
      return "analytics_seo";
    case "Video & Media":
      return "storage_cdn";
    case "Dev Tooling":
      return "database_infra";
    case "Education Services":
    case "CRM & Inbox":
    case "Voice & VoIP":
    default:
      return "partner_webhook";
  }
}

export function serializeServiceReview(
  row: ServiceReview & { events?: ServiceReviewEvent[]; _count?: { events: number } },
) {
  let meta: {
    subcategory?: string | null;
    integrationType?: string;
    pricingModel?: string;
    estimatedMonthlyCost?: string | null;
    billingOwner?: string | null;
    paidAccountRequired?: boolean;
    accountSignupRequired?: boolean;
    legalTermsAcceptanceRequired?: boolean;
    environmentScope?: string;
    conditions?: string | null;
    requestedByName?: string | null;
    reviewedByName?: string | null;
    approvedByName?: string | null;
    renewalAt?: string | null;
    trialExpiryAt?: string | null;
  } = {};
  if (row.evidenceUrls) {
    try {
      const parsed = JSON.parse(row.evidenceUrls) as typeof meta;
      if (parsed && typeof parsed === "object") meta = parsed;
    } catch {
      // Non-JSON legacy string; ignore safely.
    }
  }

  return {
    ...row,
    vendorName: row.providerIdentity,
    subcategory: meta.subcategory ?? row.providerOwnership ?? null,
    purpose: row.intendedUse,
    featuresAffected: row.capabilities,
    integrationType: meta.integrationType ?? row.technicalCompatibility ?? "api",
    officialWebsiteUrl: row.officialWebsite,
    pricingModel: meta.pricingModel ?? row.pricingSummary,
    estimatedMonthlyCost: meta.estimatedMonthlyCost ?? row.usageLimits ?? null,
    billingOwner: meta.billingOwner ?? null,
    paidAccountRequired: meta.paidAccountRequired ?? !row.pricingSummary.includes("free"),
    accountSignupRequired: meta.accountSignupRequired ?? row.requiresOwnerAuthorization,
    legalTermsAcceptanceRequired: meta.legalTermsAcceptanceRequired ?? !row.commercialUseAllowed,
    dataSentToVendor: row.dataProcessed,
    dataReceivedStored: row.dataLocationResidency,
    privacyDpaTermsSummary: row.privacyRetentionTerms,
    securityReviewSummary: row.securityArchitecture,
    requiredEnvVars: row.authRequirements || null,
    environmentScope: meta.environmentScope ?? "staging, production",
    fallbackDegradedMode: row.reliabilityRequirements,
    disableDisconnectProcedure: row.exitMigrationPlan,
    rollbackRemovalPlan: row.selfHostedAlternatives,
    ownerActionRequired: row.vendorApprovalRequirements,
    isExistingLegacy: row.isExistingService,
    integrationRegistryId: row.serviceKey,
    conditions: meta.conditions ?? row.freeTierRestrictions ?? null,
    decisionNotes: row.ownerDecisionNotes,
    requestedByName: meta.requestedByName ?? row.requestedByUserId,
    reviewedByName: meta.reviewedByName ?? row.reviewerUserId,
    approvedByName: meta.approvedByName ?? row.approverUserId,
    reviewedAt: row.reviewDate ? row.reviewDate.toISOString() : null,
    approvedAt: row.ownerDecisionAt ? row.ownerDecisionAt.toISOString() : null,
    nextReviewDate: row.nextReviewDueAt ? row.nextReviewDueAt.toISOString() : null,
    renewalAt: meta.renewalAt ?? null,
    trialExpiryAt: meta.trialExpiryAt ?? null,
    events: row.events?.map((ev) => ({
      id: ev.id,
      actorName: ev.actorUserId,
      actorRole: ev.actorRole,
      action: ev.action,
      fromStatus: ev.fromApprovalStatus,
      toStatus: ev.toApprovalStatus,
      fromLifecycle: ev.fromLifecycle,
      toLifecycle: ev.toLifecycle,
      note: ev.notes,
      createdAt: ev.createdAt.toISOString(),
    })),
  };
}

const CORE_BUILTIN_SERVICES: Array<{
  slug: string;
  serviceKey: string;
  serviceName: string;
  providerIdentity: string;
  category: ServiceReviewCategory;
  subcategory: string;
  intendedUse: string;
  capabilities: string;
  officialWebsite: string;
  docsUrl: string;
  pricingModel: string;
  dataProcessed: string;
  requiredEnvVars: string;
  reliabilityRequirements: string;
  exitMigrationPlan: string;
}> = [
  {
    slug: "core-sqlite-libsql",
    serviceKey: "core-sqlite-libsql",
    serviceName: "SQLite / LibSQL Primary Database",
    providerIdentity: "Self-Hosted / Turso LibSQL",
    category: "database_infra",
    subcategory: "Primary Relational Store",
    intendedUse: "Primary relational persistence for content, CRM, auth, queues, and governance tables.",
    capabilities: "All application routes, background workers, and admin modules",
    officialWebsite: "https://sqlite.org",
    docsUrl: "https://docs.turso.tech/sdk/ts/reference",
    pricingModel: "self_hosted",
    dataProcessed: "none",
    requiredEnvVars: "DATABASE_URL, DATABASE_PROVIDER",
    reliabilityRequirements: "Readiness endpoint returns 503 and mutations fail closed.",
    exitMigrationPlan: "Restore pre-migration snapshot from storage/backups via scripts/restore-db.ts.",
  },
  {
    slug: "core-mariadb-mysql",
    serviceKey: "core-mariadb-mysql",
    serviceName: "MariaDB / MySQL Production Engine",
    providerIdentity: "MariaDB Foundation / Self-Hosted",
    category: "database_infra",
    subcategory: "Optional Production Relational Engine",
    intendedUse: "High-concurrency relational database option maintained in full schema parity with SQLite.",
    capabilities: "All application routes and Prisma release migrations",
    officialWebsite: "https://mariadb.org",
    docsUrl: "https://www.prisma.io/docs/orm/overview/databases/mysql",
    pricingModel: "self_hosted",
    dataProcessed: "none",
    requiredEnvVars: "DATABASE_URL, DATABASE_PROVIDER, DATABASE_POOL_LIMIT, DATABASE_ACQUIRE_TIMEOUT_MS",
    reliabilityRequirements: "Fails closed when DATABASE_URL is unreachable.",
    exitMigrationPlan: "Point DATABASE_URL back to verified SQLite/MariaDB backup target.",
  },
  {
    slug: "core-smtp-nodemailer",
    serviceKey: "core-smtp-nodemailer",
    serviceName: "SMTP Outbound Email Transport",
    providerIdentity: "Configured SMTP / Self-Hosted Mail Relay",
    category: "email_newsletter",
    subcategory: "Transactional & Newsletter SMTP",
    intendedUse: "Delivers password resets, newsletter double-opt-in confirmations, and staff alerts via OutboundEmailJob queue.",
    capabilities: "Auth password reset, newsletter verification/campaigns, contact notifications",
    officialWebsite: "https://nodemailer.com",
    docsUrl: "https://nodemailer.com/smtp/",
    pricingModel: "self_hosted",
    dataProcessed: "customer_student_pii",
    requiredEnvVars: "SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM",
    reliabilityRequirements: "OutboundEmailJob persists durable queued rows and logs dry-run in local dev.",
    exitMigrationPlan: "Unset SMTP_HOST or pause email-worker / cron.",
  },
  {
    slug: "core-multi-provider-ai-router",
    serviceKey: "core-multi-provider-ai-router",
    serviceName: "Multi-Provider AI Router (UnoRouter / Groq / Gemini / OpenRouter / Ollama)",
    providerIdentity: "Multiple Configurable AI Providers",
    category: "ai_provider",
    subcategory: "LLM Inference & Governed Draft Generation",
    intendedUse: "Generates human-reviewed workflow drafts, SOP/proposal drafts, and admin assistant responses.",
    capabilities: "AI Assistant, AI Chat, AgentWorkflowJob queue, Higher Study SOP/Proposal drafts",
    officialWebsite: "https://openrouter.ai",
    docsUrl: "https://openrouter.ai/docs",
    pricingModel: "free_tier",
    dataProcessed: "operational",
    requiredEnvVars: "UNOROUTER_API_KEY, GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY, OLLAMA_BASE_URL",
    reliabilityRequirements: "Cascades across configured free-tier providers and deterministic local synthesis.",
    exitMigrationPlan: "Disable provider keys in /admin/ai-providers or route exclusively to local Ollama.",
  },
  {
    slug: "core-meta-webhooks",
    serviceKey: "core-meta-webhooks",
    serviceName: "Meta Graph & WhatsApp Cloud Webhooks",
    providerIdentity: "Meta Platforms, Inc.",
    category: "social_oauth",
    subcategory: "WhatsApp / Messenger / Instagram / Facebook Webhooks",
    intendedUse: "Receives HMAC-verified inbound messages/comments and publishes human-approved social posts.",
    capabilities: "Social Command Center, Cross-Channel Inbox, WhatsApp AI",
    officialWebsite: "https://developers.facebook.com",
    docsUrl: "https://developers.facebook.com/docs/graph-api/webhooks",
    pricingModel: "free_tier",
    dataProcessed: "customer_student_pii",
    requiredEnvVars: "META_APP_SECRET, WHATSAPP_APP_SECRET, META_WEBHOOK_VERIFY_TOKEN, WHATSAPP_VERIFY_TOKEN",
    reliabilityRequirements: "Queues social drafts for manual publishing and rejects unsigned webhooks.",
    exitMigrationPlan: "Toggle global Social Automation switch off or disconnect account in /admin/social/accounts.",
  },
];

let inventorySyncedInProcess = false;

export async function syncExistingServiceInventory(force = false): Promise<{ created: number; total: number }> {
  if (inventorySyncedInProcess && !force) {
    const total = await db.serviceReview.count();
    if (total > 0) return { created: 0, total };
  }

  const existingRows = await db.serviceReview.findMany({
    select: { slug: true, serviceKey: true },
  });
  const existingSlugs = new Set(existingRows.map((r) => r.slug));
  const existingKeys = new Set(
    existingRows.map((r) => r.serviceKey).filter((v): v is string => Boolean(v)),
  );

  let created = 0;

  for (const b of CORE_BUILTIN_SERVICES) {
    if (existingSlugs.has(b.slug) || existingKeys.has(b.serviceKey)) continue;
    await db.serviceReview.create({
      data: {
        slug: b.slug,
        serviceKey: b.serviceKey,
        serviceName: b.serviceName,
        officialWebsite: b.officialWebsite,
        docsUrl: b.docsUrl,
        providerIdentity: b.providerIdentity,
        providerOwnership: b.subcategory,
        isExistingService: true,
        category: b.category,
        intendedUse: b.intendedUse,
        capabilities: b.capabilities,
        limitations: "Subject to configured transport quotas and rate limits.",
        licenseTerms: "Open-source / configured provider terms",
        commercialUseAllowed: true,
        pricingSummary: b.pricingModel,
        usageLimits: "Bounded by application rate limiters and worker concurrency",
        freeTierRestrictions: "None for self-hosted components",
        dataProcessed: b.dataProcessed,
        dataLocationResidency: "Primary host / configured provider endpoint",
        subprocessors: b.providerIdentity,
        privacyRetentionTerms: "Governed by platform retention settings",
        securityArchitecture:
          "Inventoried from existing baseline architecture. Encrypted secret storage, SSRF protection, and HMAC verification active.",
        authRequirements: b.requiredEnvVars,
        webhookApiSecurity: "HMAC-SHA256 + replay window verification",
        technicalCompatibility: "sdk",
        reliabilityRequirements: b.reliabilityRequirements,
        vendorApprovalRequirements: "Periodic owner review",
        lockInRisk: "low",
        exitMigrationPlan: b.exitMigrationPlan,
        selfHostedAlternatives: "Local SQLite / MariaDB / Ollama / self-hosted SMTP",
        recommendedDecision: "approved_production",
        evidenceSummary: "Active baseline infrastructure component.",
        evidenceUrls: JSON.stringify({
          subcategory: b.subcategory,
          integrationType: "sdk",
          pricingModel: b.pricingModel,
          paidAccountRequired: false,
          accountSignupRequired: false,
          legalTermsAcceptanceRequired: false,
          environmentScope: "local, ci, staging, production",
        }),
        riskLevel: "low",
        approvalStatus: "approved_production",
        lifecycleState: "existing_legacy_unreviewed",
        requiresOwnerAuthorization: b.dataProcessed === "customer_student_pii",
      },
    }).catch(() => null);
    existingSlugs.add(b.slug);
    created += 1;
  }

  for (const item of INTEGRATIONS) {
    if (!isConnectable(item.mode)) continue;
    const slug = `integration-${item.id}`;
    if (existingSlugs.has(slug) || existingKeys.has(item.id)) continue;

    const envHint = item.id === "alo-education" ? "HIGHER_STUDY_REFERRAL_SECRET" : "";
    const isFree = /free|mit|apache|agpl/i.test(`${item.license} ${item.summary}`);
    const pricingModel = item.mode === "service" ? "self_hosted" : isFree ? "free_tier" : "paid";
    const paidRequired = !isFree && item.mode !== "service";
    const signupRequired = item.mode !== "service";
    const legalTermsRequired = !/mit|apache|bsd/i.test(item.license);
    const dataClass =
      item.category === "Messaging & SMS" || item.category === "Education Services"
        ? "customer_student_pii"
        : "operational";
    const mappedCategory: ServiceReviewCategory =
      item.id.includes("mail") ||
      item.id === "sparkpost" ||
      item.id === "sendgrid" ||
      item.id === "sendinblue" ||
      item.id === "sendpulse" ||
      item.id === "pepipost"
        ? "email_newsletter"
        : mapRegistryCategory(item.category);

    await db.serviceReview.create({
      data: {
        slug,
        serviceKey: item.id,
        serviceName: item.name,
        officialWebsite: item.url,
        docsUrl: item.docsUrl ?? item.url,
        providerIdentity: item.name,
        providerOwnership: item.category,
        isExistingService: true,
        category: mappedCategory,
        intendedUse: item.summary,
        capabilities: `Integration Hub (${item.category})`,
        limitations: item.integrationNote,
        licenseTerms: item.license,
        commercialUseAllowed: !item.license.includes("no asserted"),
        pricingSummary: pricingModel,
        usageLimits: "Provider-defined free/commercial quota",
        freeTierRestrictions: item.summary,
        dataProcessed: dataClass,
        dataLocationResidency: "External HTTPS API / self-hosted endpoint",
        subprocessors: item.name,
        privacyRetentionTerms: "Review vendor DPA before sending live PII",
        securityArchitecture: item.integrationNote,
        authRequirements: envHint,
        webhookApiSecurity: "HTTPS-only + SSRF DNS pinning + encrypted Setting envelope",
        technicalCompatibility: item.mode === "service" ? "self_hosted" : "api",
        reliabilityRequirements:
          "Connector remains disabled or falls back to primary transport without crashing callers.",
        vendorApprovalRequirements: paidRequired ? "Requires OWNER billing approval" : "Standard review",
        lockInRisk: "low",
        exitMigrationPlan: `Disable "${item.name}" in /admin/integrations or clear stored credentials.`,
        selfHostedAlternatives: "Self-hosted adapter / primary SMTP / local fallback",
        recommendedDecision: "pending_review",
        evidenceSummary: `Inventoried from src/lib/integrations/registry.ts (${item.mode}).`,
        evidenceUrls: JSON.stringify({
          subcategory: item.category,
          integrationType: item.mode === "service" ? "self_hosted" : "api",
          pricingModel,
          paidAccountRequired: paidRequired,
          accountSignupRequired: signupRequired,
          legalTermsAcceptanceRequired: legalTermsRequired,
          environmentScope: "staging, production",
        }),
        riskLevel: paidRequired || dataClass === "customer_student_pii" ? "medium" : "low",
        approvalStatus: "draft",
        lifecycleState: "existing_legacy_unreviewed",
        requiresOwnerAuthorization: paidRequired || signupRequired || legalTermsRequired || dataClass === "customer_student_pii",
      },
    }).catch(() => null);
    existingSlugs.add(slug);
    created += 1;
  }

  inventorySyncedInProcess = true;
  const total = await db.serviceReview.count();
  return { created, total };
}

export async function assertIntegrationAllowedToEnable(
  integrationId: string,
  envMode = process.env.NODE_ENV || "development",
): Promise<void> {
  await syncExistingServiceInventory();
  const review = await db.serviceReview.findFirst({
    where: {
      OR: [
        { serviceKey: integrationId },
        { slug: integrationId },
        { slug: `integration-${integrationId}` },
      ],
    },
  });

  if (!review) {
    throw new ServiceReviewGateError(
      `Service "${integrationId}" has no Service Review record. Create and approve a Service Review in /admin/service-reviews before enabling a new external service.`,
      "service_review_required",
      403,
    );
  }

  const explicitlyBlocked =
    review.approvalStatus === "rejected" ||
    review.approvalStatus === "suspended" ||
    review.approvalStatus === "retired" ||
    review.lifecycleState === "paused_disabled" ||
    review.lifecycleState === "retired_disconnected";

  if (explicitlyBlocked) {
    throw new ServiceReviewGateError(
      `Service "${review.serviceName}" is currently ${review.approvalStatus} (${review.lifecycleState}) in the Service Review Center and cannot be enabled.`,
      "service_review_blocked",
      403,
    );
  }

  // Section 5.2: Never block existing baseline integrations unless explicitly suspended/rejected/retired above.
  if (review.isExistingService) {
    return;
  }

  const status = review.approvalStatus as ApprovalStatus;
  if (envMode === "production") {
    if (!PRODUCTION_ALLOWED_STATUSES.has(status)) {
      throw new ServiceReviewGateError(
        `New service "${review.serviceName}" requires Super Admin / Owner production approval (current status: ${review.approvalStatus}) before it can be enabled in production.`,
        "production_approval_required",
        403,
      );
    }
  } else if (!STAGING_ALLOWED_STATUSES.has(status)) {
    throw new ServiceReviewGateError(
      `New service "${review.serviceName}" requires approval in /admin/service-reviews (current status: ${review.approvalStatus}) before enabling.`,
      "service_approval_required",
      403,
    );
  }
}

export async function createServiceReviewProposal(
  input: Record<string, unknown>,
  actor: ReviewActor,
) {
  const serviceName = String(input.serviceName ?? "").trim();
  const baseSlug = input.slug ? String(input.slug).trim() : slugifyService(serviceName);
  if (!baseSlug) {
    throw new ServiceReviewGateError("Could not derive a valid slug for service review.", "invalid_slug", 400);
  }

  const requiredEnvVars = validateEnvVarNamesOnly(
    typeof input.requiredEnvVars === "string" ? input.requiredEnvVars : null,
  );

  const clash = await db.serviceReview.findUnique({ where: { slug: baseSlug }, select: { id: true } });
  const slug = clash ? `${baseSlug}-${Date.now().toString(36).slice(-4)}` : baseSlug;

  const toDate = (v: unknown): Date | null => {
    if (!v || typeof v !== "string" || !v.trim()) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  const paidAccountRequired = Boolean(input.paidAccountRequired);
  const accountSignupRequired = Boolean(input.accountSignupRequired);
  const legalTermsAcceptanceRequired = Boolean(input.legalTermsAcceptanceRequired);
  const dataSentToVendor = String(input.dataSentToVendor ?? "none");
  const needsOwner =
    paidAccountRequired ||
    accountSignupRequired ||
    legalTermsAcceptanceRequired ||
    dataSentToVendor === "customer_student_pii" ||
    dataSentToVendor === "sensitive";

  return db.$transaction(async (tx) => {
    const created = await tx.serviceReview.create({
      data: {
        slug,
        serviceKey: input.integrationRegistryId ? String(input.integrationRegistryId) : null,
        serviceName,
        officialWebsite: input.officialWebsiteUrl ? String(input.officialWebsiteUrl) : "https://example.invalid",
        docsUrl: input.docsUrl ? String(input.docsUrl) : null,
        providerIdentity: input.vendorName ? String(input.vendorName) : serviceName,
        providerOwnership: input.subcategory ? String(input.subcategory) : String(input.category),
        isExistingService: false,
        category: String(input.category),
        intendedUse: String(input.purpose),
        capabilities: String(input.featuresAffected ?? ""),
        limitations: input.conditions ? String(input.conditions) : "Pending review",
        licenseTerms: legalTermsAcceptanceRequired ? "Vendor legal terms required" : "Standard API terms",
        commercialUseAllowed: !legalTermsAcceptanceRequired,
        pricingSummary: String(input.pricingModel ?? "free"),
        usageLimits: input.estimatedMonthlyCost ? String(input.estimatedMonthlyCost) : "Free / bounded",
        freeTierRestrictions: input.conditions ? String(input.conditions) : "",
        isPricingEstimate: Boolean(input.estimatedMonthlyCost),
        dataProcessed: dataSentToVendor,
        dataLocationResidency: input.dataReceivedStored ? String(input.dataReceivedStored) : "External API",
        subprocessors: input.vendorName ? String(input.vendorName) : serviceName,
        privacyRetentionTerms: input.privacyDpaTermsSummary ? String(input.privacyDpaTermsSummary) : "Pending DPA review",
        securityArchitecture: input.securityReviewSummary ? String(input.securityReviewSummary) : "Pending security review",
        authRequirements: requiredEnvVars ?? "",
        webhookApiSecurity: "HTTPS + signature verification required",
        technicalCompatibility: String(input.integrationType ?? "api"),
        reliabilityRequirements: input.fallbackDegradedMode ? String(input.fallbackDegradedMode) : "Graceful fallback required",
        vendorApprovalRequirements: input.ownerActionRequired ? String(input.ownerActionRequired) : (needsOwner ? "OWNER sign-off required" : "None"),
        lockInRisk: paidAccountRequired ? "medium" : "low",
        exitMigrationPlan: input.disableDisconnectProcedure ? String(input.disableDisconnectProcedure) : "Disable via Service Review Center",
        selfHostedAlternatives: input.rollbackRemovalPlan ? String(input.rollbackRemovalPlan) : "Revert to local/built-in provider",
        recommendedDecision: "pending_review",
        evidenceSummary: `Proposed by ${actor.name || actor.email}`,
        evidenceUrls: JSON.stringify({
          subcategory: input.subcategory ? String(input.subcategory) : null,
          integrationType: String(input.integrationType ?? "api"),
          pricingModel: String(input.pricingModel ?? "free"),
          estimatedMonthlyCost: input.estimatedMonthlyCost ? String(input.estimatedMonthlyCost) : null,
          billingOwner: input.billingOwner ? String(input.billingOwner) : null,
          paidAccountRequired,
          accountSignupRequired,
          legalTermsAcceptanceRequired,
          environmentScope: String(input.environmentScope ?? "local"),
          conditions: input.conditions ? String(input.conditions) : null,
          requestedByName: actor.name || actor.email,
          renewalAt: input.renewalAt ? String(input.renewalAt) : null,
          trialExpiryAt: input.trialExpiryAt ? String(input.trialExpiryAt) : null,
        }),
        riskLevel: needsOwner ? "high" : "low",
        approvalStatus: "draft",
        lifecycleState: (input.lifecycleState as LifecycleState | undefined) ?? "proposed",
        requiresOwnerAuthorization: needsOwner,
        requestedByUserId: actor.userId,
        requestedByType: "human",
        nextReviewDueAt: toDate(input.nextReviewDate),
      },
    });

    await tx.serviceReviewEvent.create({
      data: {
        serviceReviewId: created.id,
        actorUserId: actor.userId,
        actorRole: actor.role,
        actorType: "human",
        action: "created",
        fromApprovalStatus: null,
        toApprovalStatus: created.approvalStatus,
        fromLifecycle: null,
        toLifecycle: created.lifecycleState,
        notes: `Proposed external service "${created.serviceName}" (${created.category}).`,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: actor.userId,
        action: "service_review.create",
        resource: "ServiceReview",
        resourceId: created.id,
        meta: JSON.stringify({
          slug: created.slug,
          serviceName: created.serviceName,
          category: created.category,
          requiresOwnerAuthorization: created.requiresOwnerAuthorization,
          dataProcessed: created.dataProcessed,
        }),
      },
    });

    return serializeServiceReview(created);
  });
}

export async function decideServiceReview(
  id: string,
  decisionInput: {
    action:
      | "submit_for_review"
      | "request_owner_info"
      | "approve_free_only"
      | "approve_staging_only"
      | "approve_production"
      | "approve_with_conditions"
      | "reject"
      | "suspend"
      | "emergency_pause"
      | "retire";
    decisionNotes?: string;
    conditions?: string;
    lifecycleState?: LifecycleState;
    ownerSelfApprovalOverride?: boolean;
  },
  actor: ReviewActor,
) {
  const existing = await db.serviceReview.findUnique({ where: { id } });
  if (!existing) {
    throw new ServiceReviewGateError("Service review not found.", "not_found", 404);
  }
  const serializedExisting = serializeServiceReview(existing);

  const actorRole = actor.role as UserRole;
  if (decisionInput.action === "submit_for_review") {
    if (!hasPermission(actorRole, "service_reviews.create") && !hasPermission(actorRole, "service_reviews.review")) {
      throw new ServiceReviewGateError("Insufficient permissions to submit a service review.", "forbidden", 403);
    }
    const nextLifecycle: LifecycleState = existing.isExistingService
      ? "existing_under_review"
      : "awaiting_super_admin_approval";
    return db.$transaction(async (tx) => {
      const updated = await tx.serviceReview.update({
        where: { id },
        data: {
          approvalStatus: "pending_review",
          lifecycleState: decisionInput.lifecycleState ?? nextLifecycle,
          requestedByUserId: existing.requestedByUserId ?? actor.userId,
        },
      });
      await tx.serviceReviewEvent.create({
        data: {
          serviceReviewId: id,
          actorUserId: actor.userId,
          actorRole: actor.role,
          actorType: "human",
          action: "submit_for_review",
          fromApprovalStatus: existing.approvalStatus,
          toApprovalStatus: updated.approvalStatus,
          fromLifecycle: existing.lifecycleState,
          toLifecycle: updated.lifecycleState,
          notes: decisionInput.decisionNotes || "Submitted for Super Admin / Owner review.",
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: "service_review.submit",
          resource: "ServiceReview",
          resourceId: id,
          meta: JSON.stringify({ slug: existing.slug, toStatus: updated.approvalStatus }),
        },
      });
      return serializeServiceReview(updated);
    });
  }

  if (!hasPermission(actorRole, "service_reviews.approve")) {
    throw new ServiceReviewGateError(
      "Only SUPER_ADMIN or OWNER can approve, reject, suspend, or retire external services.",
      "approve_permission_required",
      403,
    );
  }

  const isApprovalGrant =
    decisionInput.action === "approve_free_only" ||
    decisionInput.action === "approve_staging_only" ||
    decisionInput.action === "approve_production" ||
    decisionInput.action === "approve_with_conditions";

  // Section 5.8: Block self-approval!
  if (isApprovalGrant && existing.requestedByUserId && existing.requestedByUserId === actor.userId) {
    const canSoleOwnerOverride =
      actor.role === "OWNER" &&
      decisionInput.ownerSelfApprovalOverride === true &&
      Boolean(decisionInput.decisionNotes && decisionInput.decisionNotes.trim().length >= 10);
    if (!canSoleOwnerOverride) {
      throw new ServiceReviewGateError(
        "Self-approval is prohibited: the requester who proposed a service cannot approve it (unless sole OWNER provides explicit ownerSelfApprovalOverride + audit justification).",
        "self_approval_denied",
        403,
      );
    }
  }

  // Section 5.8: Paid services, vendor signup, legal terms, or customer/student PII require explicit OWNER role (`service_reviews.owner_decide`)!
  const ownerGateRequired =
    existing.requiresOwnerAuthorization ||
    serializedExisting.paidAccountRequired ||
    serializedExisting.accountSignupRequired ||
    serializedExisting.legalTermsAcceptanceRequired ||
    existing.dataProcessed === "customer_student_pii" ||
    existing.dataProcessed === "sensitive";

  if (isApprovalGrant && ownerGateRequired && actorRole !== "OWNER") {
    throw new ServiceReviewGateError(
      "Explicit OWNER authorization is required to approve paid services, new vendor account signups, legal terms, or customer/student PII data transfers.",
      "owner_authorization_required",
      403,
    );
  }

  if (decisionInput.action === "approve_free_only" && serializedExisting.paidAccountRequired) {
    throw new ServiceReviewGateError(
      "Cannot mark a service requiring a paid account as approved_free_only.",
      "paid_conflict",
      400,
    );
  }

  const statusMap: Record<
    Exclude<typeof decisionInput.action, "submit_for_review">,
    { status: ApprovalStatus; lifecycle: LifecycleState }
  > = {
    request_owner_info: { status: "needs_owner_info", lifecycle: "under_security_review" },
    approve_free_only: { status: "approved_free_only", lifecycle: "approved_not_configured" },
    approve_staging_only: { status: "approved_staging_only", lifecycle: "configured_staging" },
    approve_production: { status: "approved_production", lifecycle: "approved_for_production" },
    approve_with_conditions: { status: "approved_with_conditions", lifecycle: "approved_not_configured" },
    reject: { status: "rejected", lifecycle: "retired_disconnected" },
    suspend: { status: "suspended", lifecycle: "paused_disabled" },
    emergency_pause: { status: "suspended", lifecycle: "paused_disabled" },
    retire: { status: "retired", lifecycle: "retired_disconnected" },
  };

  const mapped = statusMap[decisionInput.action];
  const now = new Date();
  const nextReviewDefault =
    isApprovalGrant && !existing.nextReviewDueAt
      ? new Date(now.getTime() + 180 * 24 * 60 * 60_000)
      : existing.nextReviewDueAt;

  return db.$transaction(async (tx) => {
    const updated = await tx.serviceReview.update({
      where: { id },
      data: {
        approvalStatus: mapped.status,
        lifecycleState: decisionInput.lifecycleState ?? mapped.lifecycle,
        reviewerUserId: actor.userId,
        reviewDate: now,
        ...(isApprovalGrant
          ? {
              approverUserId: actor.userId,
              ...(actor.role === "OWNER" ? { ownerDecisionByUserId: actor.userId } : {}),
              ownerDecisionAt: now,
              nextReviewDueAt: nextReviewDefault,
            }
          : {}),
        ...(decisionInput.decisionNotes !== undefined
          ? { ownerDecisionNotes: decisionInput.decisionNotes || null }
          : {}),
        ...(decisionInput.conditions !== undefined
          ? { freeTierRestrictions: decisionInput.conditions || "" }
          : {}),
      },
    });

    if (
      (decisionInput.action === "emergency_pause" ||
        decisionInput.action === "suspend" ||
        decisionInput.action === "retire") &&
      existing.serviceKey
    ) {
      const settingKey = `integrations:${existing.serviceKey}`;
      const existingSetting = await tx.setting.findUnique({ where: { key: settingKey } });
      if (existingSetting) {
        try {
          const parsed = JSON.parse(existingSetting.value) as Record<string, unknown>;
          parsed.enabled = false;
          await tx.setting.update({
            where: { key: settingKey },
            data: { value: JSON.stringify(parsed) },
          });
        } catch {
          // Ignore malformed JSON; audit record still captures pause.
        }
      }
    }

    await tx.serviceReviewEvent.create({
      data: {
        serviceReviewId: id,
        actorUserId: actor.userId,
        actorRole: actor.role,
        actorType: "human",
        action: decisionInput.action,
        fromApprovalStatus: existing.approvalStatus,
        toApprovalStatus: updated.approvalStatus,
        fromLifecycle: existing.lifecycleState,
        toLifecycle: updated.lifecycleState,
        notes: decisionInput.decisionNotes || null,
        evidenceSnapshot: decisionInput.ownerSelfApprovalOverride
          ? JSON.stringify({ ownerSelfApprovalOverride: true })
          : null,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: actor.userId,
        action: `service_review.${decisionInput.action}`,
        resource: "ServiceReview",
        resourceId: id,
        meta: JSON.stringify({
          slug: existing.slug,
          fromStatus: existing.approvalStatus,
          toStatus: updated.approvalStatus,
          toLifecycle: updated.lifecycleState,
          ownerSelfApprovalOverride: Boolean(decisionInput.ownerSelfApprovalOverride),
        }),
      },
    });

    if (existing.requestedByUserId && existing.requestedByUserId !== actor.userId) {
      await tx.notification.create({
        data: {
          userId: existing.requestedByUserId,
          type: "service_review",
          title: `Service Review ${updated.approvalStatus}: ${existing.serviceName}`,
          message:
            decisionInput.decisionNotes ||
            `Service "${existing.serviceName}" transitioned to ${updated.approvalStatus}.`,
          link: "/admin/service-reviews",
        },
      }).catch(() => undefined);
    }

    return serializeServiceReview(updated);
  });
}

export async function computeServiceReviewReminders(now = new Date()) {
  const windowEnd = new Date(now.getTime() + 30 * 24 * 60 * 60_000);
  const items = await db.serviceReview.findMany({
    where: {
      OR: [
        { approvalStatus: { in: ["pending_review", "needs_owner_info"] } },
        { lifecycleState: { in: ["existing_legacy_unreviewed", "key_rotation_due", "renewal_due", "degraded"] } },
        { nextReviewDueAt: { lte: windowEnd } },
      ],
    },
    orderBy: [{ updatedAt: "desc" }],
    take: 100,
    select: {
      id: true,
      slug: true,
      serviceName: true,
      category: true,
      approvalStatus: true,
      lifecycleState: true,
      isExistingService: true,
      nextReviewDueAt: true,
    },
  });

  return items.map((item) => {
    const reasons: string[] = [];
    if (item.approvalStatus === "pending_review") reasons.push("pending_super_admin_review");
    if (item.approvalStatus === "needs_owner_info") reasons.push("awaiting_owner_information");
    if (item.lifecycleState === "existing_legacy_unreviewed") reasons.push("legacy_service_unreviewed");
    if (item.lifecycleState === "key_rotation_due") reasons.push("key_rotation_due");
    if (item.lifecycleState === "renewal_due") reasons.push("renewal_due");
    if (item.lifecycleState === "degraded") reasons.push("service_degraded");
    if (item.nextReviewDueAt && item.nextReviewDueAt <= windowEnd) reasons.push("periodic_review_due");
    return {
      id: item.id,
      slug: item.slug,
      serviceName: item.serviceName,
      category: item.category,
      approvalStatus: item.approvalStatus,
      lifecycleState: item.lifecycleState,
      isExistingLegacy: item.isExistingService,
      nextReviewDate: item.nextReviewDueAt ? item.nextReviewDueAt.toISOString() : null,
      reasons,
    };
  });
}
