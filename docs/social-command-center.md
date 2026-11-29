# Social Command Center — implementation notes, not an operations runbook

> The route and behavior notes below describe repository implementation only. No production social-provider account, webhook, credential, database, scheduler, or deployment was accessed or verified during this review. Do not treat them as active configuration or paste secrets into cron entries, URLs, logs, or command arguments.

## Routes (source-code inventory only)
- Admin UI: `/admin/social` · Accounts `/admin/social/accounts` · Inbox `/admin/social/inbox` · Approvals `/admin/social/approvals` · Personality `/admin/social/personality` · Content `/admin/social/content` · Rules & switches `/admin/social/rules`
- Webhook route families: `POST /api/v1/social/webhooks/{facebook|whatsapp|instagram}` (provider verification behavior is implemented in source; production registration is unverified).
- Publisher cron route: `/api/cron/social-publish`. No schedule or active scheduler has been verified. Review the current authorization, side effects, and secret-injection mechanism before any approved setup.

## Safety model
- Global auto-reply defaults **OFF**. Every automated send re-reads `SocialAutomationState` + account + rule state **immediately before sending** (`assertAutomationAllowedNow`); unverifiable state = no send.
- OFF suppresses queued unsent replies in the same transaction. Already-delivered messages **cannot be recalled** — UI states this explicitly.
- Manual replies (`POST /inbox/[id]`) and approval-sends are human actions and remain available while automation is OFF.
- High-risk categories (complaint/sensitive/human-required), low confidence, and `neverAnswerTopics` always route to approval/escalation.
- Dedup: unique `(provider, providerEventId)` + unique `providerMessageId`. Own messages never answered.

## External setup and data changes — not authorized here

The provider permissions, account registrations, webhook URLs, credentials, database migration state, backup, and scheduler are unverified. Do not register production webhooks, change credentials, create a schedule, connect accounts, send test content, seed records, or migrate a live database based on this document. An authorized owner must verify each provider and target, review current route/job side effects, rehearse with sandbox accounts and disposable data, and approve a host-specific plan.

## Recovery boundary

No backup or restore readiness is claimed. Application-artifact rollback does not undo migrations or provider-side posts. Do not drop tables, run schema push/reset, or restore an older database as a rollback shortcut; that can destroy social records or discard later writes. A production recovery requires explicit data-owner approval for the exact target and recovery point, a verified backup, reviewed loss/reconciliation impact, and a tested recovery procedure. See [`PHASE-5-DATABASE.md`](PHASE-5-DATABASE.md) for repository-level database findings only.

## Known limits
- YouTube/LinkedIn/TikTok adapters registered but disabled pending official API access. WhatsApp cannot publish feed posts (platform limit) — surfaced in UI.
- Local inference still needs hardware; if the LLM is unavailable the pipeline falls back to approved-FAQ/knowledge replies or a safe "team will reply" message — manual mode always works.
