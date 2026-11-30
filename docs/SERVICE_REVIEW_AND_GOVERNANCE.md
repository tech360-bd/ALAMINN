# Service Review & Approval Center

The **Service Review & Approval Center** (`/admin/service-reviews`, API `/api/v1/admin/service-reviews/**`, domain `src/lib/service-reviews/`) provides centralized governance for all external services, APIs, AI providers, messaging gateways, storage, infrastructure dependencies, and outbound connectors.

## Core Governance Guarantees

1. **Non-Blocking Baseline Inventory:** All services already present in the codebase (`src/lib/integrations/registry.ts` and built-in database/SMTP/AI/Meta transports) are automatically inventoried with `isExistingService: true` and `lifecycleState: "existing_legacy_unreviewed"`. Existing working integrations are **never** disconnected or blocked unless an authorized `SUPER_ADMIN` or `OWNER` explicitly suspends or retires them.
2. **Mandatory Prior Approval for New Services:** Newly proposed external services (`isExistingService: false`) cannot be enabled in staging without `approved_free_only`, `approved_staging_only`, `approved_production`, or `approved_with_conditions`, and cannot be enabled in production without `approved_production`, `approved_free_only`, or `approved_with_conditions`.
3. **Anti-Self-Approval:** A requester cannot approve their own service proposal (`403 self_approval_denied`). A narrow, audited `ownerSelfApprovalOverride` flag exists solely for the `OWNER` role (requiring a mandatory audit justification) so single-owner deployments cannot deadlock.
4. **Explicit Owner Gate:** Services involving paid billing (`paidAccountRequired`), new vendor registration (`accountSignupRequired`), legal/DPA acceptance (`legalTermsAcceptanceRequired`), or `customer_student_pii` / `sensitive` data transfers require the `OWNER` role (`service_reviews.owner_decide`).
5. **Secret-Free Metadata:** `requiredEnvVars` accepts uppercase environment variable names only (`validateEnvVarNamesOnly`); assignments (`=`), colons, and token-shaped strings are rejected at validation time.

## Supported Categories (10)

- `ai_provider` — AI Providers / Models / Gateways
- `email_newsletter` — Email / SMTP / Newsletter Providers
- `sms_messaging` — SMS / WhatsApp / Messaging Providers
- `social_oauth` — Social Media OAuth / Publishing / Webhook APIs
- `analytics_seo` — Analytics / Tracking / SEO / AEO Services
- `storage_cdn` — Storage / Upload / CDN / Media Processing
- `database_infra` — Database / Hosting / Backup / Monitoring / Cron / Queue
- `auth_security` — Authentication / CAPTCHA / Bot Protection / Security
- `payment_billing` — Payment / Billing / Subscription Services
- `partner_webhook` — Partner APIs, Education Data Sources, Webhooks, & Connectors

## Approval Statuses (10) & Lifecycle States (16)

- **Approval statuses:** `draft`, `pending_review`, `needs_owner_info`, `approved_free_only`, `approved_staging_only`, `approved_production`, `approved_with_conditions`, `rejected`, `suspended`, `retired`.
- **Lifecycle states:** `existing_legacy_unreviewed`, `existing_under_review`, `proposed`, `under_security_review`, `awaiting_super_admin_approval`, `approved_not_configured`, `configured_staging`, `tested_staging`, `approved_for_production`, `configured_production`, `active`, `degraded`, `paused_disabled`, `key_rotation_due`, `renewal_due`, `retired_disconnected`.
