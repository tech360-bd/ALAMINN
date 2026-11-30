/**
 * Canonical constants, enums, and validation schemas for the
 * Service Review & Approval Center (Section 5).
 */
import { z } from "zod";

export const SERVICE_REVIEW_CATEGORIES = [
  "ai_provider",
  "email_newsletter",
  "sms_messaging",
  "social_oauth",
  "analytics_seo",
  "storage_cdn",
  "database_infra",
  "auth_security",
  "payment_billing",
  "partner_webhook",
] as const;

export type ServiceReviewCategory = (typeof SERVICE_REVIEW_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<ServiceReviewCategory, string> = {
  ai_provider: "AI Providers / Models / Gateways",
  email_newsletter: "Email / SMTP / Newsletter Providers",
  sms_messaging: "SMS / WhatsApp / Messaging Providers",
  social_oauth: "Social Media OAuth / Publishing / Webhook APIs",
  analytics_seo: "Analytics / Tracking / SEO / AEO Services",
  storage_cdn: "Storage / Upload / CDN / Media Processing",
  database_infra: "Database / Hosting / Backup / Monitoring / Cron / Queue",
  auth_security: "Authentication / CAPTCHA / Bot Protection / Security",
  payment_billing: "Payment / Billing / Subscription Services",
  partner_webhook: "Partner APIs, Education Data Sources, Webhooks, & Connectors",
};

export const INTEGRATION_TYPES = [
  "api",
  "sdk",
  "oauth",
  "webhook",
  "smtp",
  "hosted_embed",
  "dns",
  "cli",
  "self_hosted",
] as const;

export const PRICING_MODELS = [
  "free",
  "free_tier",
  "trial",
  "paid",
  "self_hosted",
  "usage_based",
] as const;

export const DATA_CLASSIFICATIONS = [
  "none",
  "public",
  "operational",
  "staff",
  "customer_student_pii",
  "sensitive",
] as const;

export const APPROVAL_STATUSES = [
  "draft",
  "pending_review",
  "needs_owner_info",
  "approved_free_only",
  "approved_staging_only",
  "approved_production",
  "approved_with_conditions",
  "rejected",
  "suspended",
  "retired",
] as const;

export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const LIFECYCLE_STATES = [
  "existing_legacy_unreviewed",
  "existing_under_review",
  "proposed",
  "under_security_review",
  "awaiting_super_admin_approval",
  "approved_not_configured",
  "configured_staging",
  "tested_staging",
  "approved_for_production",
  "configured_production",
  "active",
  "degraded",
  "paused_disabled",
  "key_rotation_due",
  "renewal_due",
  "retired_disconnected",
] as const;

export type LifecycleState = (typeof LIFECYCLE_STATES)[number];

export const PRODUCTION_ALLOWED_STATUSES = new Set<ApprovalStatus>([
  "approved_production",
  "approved_free_only",
  "approved_with_conditions",
]);

export const STAGING_ALLOWED_STATUSES = new Set<ApprovalStatus>([
  "approved_free_only",
  "approved_staging_only",
  "approved_production",
  "approved_with_conditions",
]);

/**
 * Guard ensuring `requiredEnvVars` contains ONLY env var names (e.g. `SMTP_HOST, SMTP_PASS`)
 * and NEVER contains `=` assignments, bearer tokens, or secret-looking values.
 */
const ENV_VAR_NAME_LIST_RE = /^[A-Z][A-Z0-9_]*(?:\s*,\s*[A-Z][A-Z0-9_]*)*$/;

export function validateEnvVarNamesOnly(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const normalized = raw
    .split(/[,\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
  if (!normalized) return null;
  if (
    normalized.includes("=") ||
    normalized.includes(":") ||
    /\b(sk-|ghp_|xox[baprs]-|AIza|eyJ[A-Za-z0-9_-]{10,})/i.test(normalized) ||
    !ENV_VAR_NAME_LIST_RE.test(normalized)
  ) {
    throw new Error(
      "requiredEnvVars must list uppercase environment variable names only (e.g. SMTP_HOST, SMTP_PASS) — never secret values.",
    );
  }
  return normalized;
}

export const ServiceReviewInputSchema = z.object({
  slug: z.string().trim().min(2).max(100).regex(/^[a-z0-9][a-z0-9-_]*$/).optional(),
  serviceName: z.string().trim().min(2).max(160),
  vendorName: z.string().trim().max(160).nullable().optional(),
  category: z.enum(SERVICE_REVIEW_CATEGORIES),
  subcategory: z.string().trim().max(120).nullable().optional(),
  purpose: z.string().trim().min(5).max(4000),
  featuresAffected: z.string().trim().max(2000).optional().default(""),
  integrationType: z.enum(INTEGRATION_TYPES).optional().default("api"),
  officialWebsiteUrl: z.string().trim().url().max(500).nullable().optional().or(z.literal("")),
  docsUrl: z.string().trim().url().max(500).nullable().optional().or(z.literal("")),
  pricingModel: z.enum(PRICING_MODELS).optional().default("free"),
  estimatedMonthlyCost: z.string().trim().max(120).nullable().optional(),
  billingOwner: z.string().trim().max(160).nullable().optional(),
  paidAccountRequired: z.boolean().optional().default(false),
  accountSignupRequired: z.boolean().optional().default(false),
  legalTermsAcceptanceRequired: z.boolean().optional().default(false),
  dataSentToVendor: z.enum(DATA_CLASSIFICATIONS).optional().default("none"),
  dataReceivedStored: z.string().trim().max(2000).nullable().optional(),
  privacyDpaTermsSummary: z.string().trim().max(4000).nullable().optional(),
  securityReviewSummary: z.string().trim().max(4000).nullable().optional(),
  requiredEnvVars: z.string().trim().max(1000).nullable().optional(),
  environmentScope: z.string().trim().max(120).optional().default("local"),
  fallbackDegradedMode: z.string().trim().max(2000).nullable().optional(),
  disableDisconnectProcedure: z.string().trim().max(2000).nullable().optional(),
  rollbackRemovalPlan: z.string().trim().max(2000).nullable().optional(),
  ownerActionRequired: z.string().trim().max(2000).nullable().optional(),
  conditions: z.string().trim().max(2000).nullable().optional(),
  integrationRegistryId: z.string().trim().max(100).nullable().optional(),
  lifecycleState: z.enum(LIFECYCLE_STATES).optional(),
  nextReviewDate: z.string().datetime().nullable().optional().or(z.literal("")),
  renewalAt: z.string().datetime().nullable().optional().or(z.literal("")),
  trialExpiryAt: z.string().datetime().nullable().optional().or(z.literal("")),
});

export const ServiceReviewDecisionSchema = z.object({
  action: z.enum([
    "submit_for_review",
    "request_owner_info",
    "approve_free_only",
    "approve_staging_only",
    "approve_production",
    "approve_with_conditions",
    "reject",
    "suspend",
    "emergency_pause",
    "retire",
  ]),
  decisionNotes: z.string().trim().max(4000).optional(),
  conditions: z.string().trim().max(2000).optional(),
  lifecycleState: z.enum(LIFECYCLE_STATES).optional(),
  ownerSelfApprovalOverride: z.boolean().optional().default(false),
});
