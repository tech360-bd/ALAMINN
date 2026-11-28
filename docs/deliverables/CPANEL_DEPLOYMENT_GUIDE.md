# cPanel deployment notes — historical and unverified

> **Not an approved or verified deployment runbook.** Earlier versions contained setup, filesystem, permission, build, database, migration, seeding, cron, health-check, and rollback instructions. Their host, domain, paths, provider, schema, service manager, and command side effects have not been verified. Those commands are intentionally removed.

No production host, cPanel account, application, database, backup, scheduler, or external service was accessed or changed during this review. The active topology, deployed release, credentials, migration history, backup inventory, and recovery capability remain unknown.

## Before any future deployment

An authorized owner must independently confirm the exact host, application root, domain, runtime, proxy, service manager, environment injection, database provider and target, current release, and migration ledger. Review the precise release artifact and every command's effects. Require a representative isolated rehearsal, verified recovery point, rollback/fix-forward plan, owner approval, and a documented change window. If any target or permission is unclear, stop.

## Database and recovery boundary

This file does not authorize or provide commands to install, migrate, seed, push a schema, reset, back up, restore, or modify an existing database. Seeding may create or update privileged records; an old restore can discard later writes. A backup file or checksum is not proof that production can be recovered. Database recovery requires separate data-owner approval for the exact target and recovery point, plus a tested reconciliation plan.

## Evidence boundary

Historical route responses, cron schedules, database counts, SMTP settings, credentials, build results, backup status, and cPanel paths elsewhere in older copies are not current evidence. Repository configuration and CI results do not verify the deployed environment. Use an owner-verified, environment-specific runbook rather than this historical artifact.

For repository-level database findings and guarded isolated-rehearsal boundaries, see [`../PHASE-5-DATABASE.md`](../PHASE-5-DATABASE.md). That document does not establish the live deployment topology or authorize a production operation.
