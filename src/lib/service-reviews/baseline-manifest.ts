/**
 * Audited, frozen baseline inventory manifest for ALAMINN external services.
 *
 * SECURITY RATIONALE (Section 2 — Approval-Gate Integrity):
 * Determining `isExistingService` dynamically from every entry in
 * `src/lib/integrations/registry.ts` would allow a newly added registry entry
 * to inherit `isExistingService: true` and bypass the new-service approval gate.
 *
 * Instead, this manifest freezes the exact set of built-in core transports and
 * connectable Integration Registry IDs that existed on `main` (`c12d4bb`) prior
 * to the introduction of the Service Review & Approval Center.
 *
 * - Providers listed in this manifest are genuine pre-existing baseline services:
 *   existing working integrations continue operating without disruption unless
 *   explicitly rejected, suspended, or retired.
 * - Any provider NOT in this manifest (including new entries added to
 *   `INTEGRATIONS`, manually proposed services, or unknown IDs) defaults to
 *   `isExistingService: false` and MUST obtain prior Service Review approval
 *   (and explicit `OWNER` authorization when paid/signup/legal/PII applies).
 */

export const BASELINE_INVENTORY_MANIFEST_VERSION = "2026-11-30.v1" as const;
export const BASELINE_SOURCE_COMMIT = "c12d4bb190a795d3a33378d9b18bf68cb0fc0192" as const;

export const FROZEN_BASELINE_CORE_SERVICE_KEYS = Object.freeze([
  "core-sqlite-libsql",
  "core-mariadb-mysql",
  "core-smtp-nodemailer",
  "core-multi-provider-ai-router",
  "core-meta-webhooks",
] as const);

export const FROZEN_BASELINE_INTEGRATION_IDS = Object.freeze([
  "alo-education",
  "httpsms",
  "opensms",
  "domovina-sms",
  "textbelt",
  "twilio",
  "plivo",
  "sparkpost",
  "mailgun",
  "sendgrid",
  "mailjet",
  "sendinblue",
  "sendpulse",
  "pepipost",
  "elasticemail",
  "resend",
  "smtp",
  "wacrm",
  "deskcomm",
  "postiz",
  "meta-ai",
  "openrouter",
  "dify",
  "runninghub",
  "moneyprinter",
  "openshorts",
  "pixelle",
  "voicebox",
  "open-seo",
  "mailcheap",
  "presenton",
  "voip-privacy",
  "litellm",
  "librechat",
  "open-webui",
  "activepieces",
  "temporal",
  "directus",
  "nocobase",
  "caprover",
  "dokku",
  "aider",
  "swe-agent",
] as const);

const BASELINE_CORE_SET: ReadonlySet<string> = new Set(FROZEN_BASELINE_CORE_SERVICE_KEYS);
const BASELINE_INTEGRATION_SET: ReadonlySet<string> = new Set(FROZEN_BASELINE_INTEGRATION_IDS);

export function isGenuineBaselineIntegrationId(integrationId: string | null | undefined): boolean {
  if (!integrationId || typeof integrationId !== "string") return false;
  return BASELINE_INTEGRATION_SET.has(integrationId.trim());
}

export function isGenuineBaselineCoreServiceKey(serviceKey: string | null | undefined): boolean {
  if (!serviceKey || typeof serviceKey !== "string") return false;
  return BASELINE_CORE_SET.has(serviceKey.trim());
}

export function isGenuineBaselineServiceKey(serviceKey: string | null | undefined): boolean {
  if (!serviceKey || typeof serviceKey !== "string") return false;
  const trimmed = serviceKey.trim();
  return BASELINE_INTEGRATION_SET.has(trimmed) || BASELINE_CORE_SET.has(trimmed);
}
