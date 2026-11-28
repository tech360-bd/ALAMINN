# Database setup — historical notes only

> **Unverified historical material; not an approved setup or production runbook.** This document previously contained stale database targets, broad-privilege guidance, manual schema mutation, migration/reset/schema-push instructions, seed examples, and restore commands. Those procedures have been removed because the live provider, host, account, migration ledger, backup state, and authorization are unknown. Do not use this file to create, change, migrate, seed, repair, or restore any database.

## Verification status

No production database was accessed, inspected, migrated, seeded, backed up, or restored for this review. No production topology or target was confirmed. Values and counts from earlier versions of this document were historical claims only and are not evidence of the live system. Credential-like examples were redacted; this does not establish whether any matching value was ever used. Rotate any credential that may have been active.

The checked-in project has multiple database-related scripts and schema artifacts. Their presence does not prove which provider, generated client, migration history, or database is active in any deployment. The legacy cPanel setup, seed, and `verify-db.ts` references in earlier versions were not established as current instructions. The repository does contain `scripts/database-catalog.mjs`; its `--approved-read-only` argument is an explicit guard, not proof that the supplied connection target is correct, owner-approved, or operationally safe. Do not run it against a live target based solely on this note. Even aggregate reports may be sensitive.

## Required gates before any future change

An authorized database owner and deployment operator must independently:

1. Confirm the live application, network path, database provider, exact host/schema, and account using an approved source of truth. Do not infer them from historical names, `.env` examples, or checked-in deployment files.
2. Confirm the requested change and its impact, including whether it can create, alter, overwrite, or delete data. Keep application runtime and migration privileges separate where the platform supports it; grant only the approved minimum, for the shortest necessary period.
3. Inspect the actual deployed schema and migration ledger without modifying them. Stop if provider, history, checksums, or schema differ from the reviewed migration.
4. Create and independently verify a restorable backup using the organization's current, verified procedure. Confirm the exact recovery point, storage location, access controls, retention, and available restore path.
5. Test the exact reviewed forward migration and application release on isolated staging with representative, non-production data. Confirm monitoring, rollback/forward-fix steps, and data-owner approval before a production window.
6. Record approval and validation evidence, then run only the reviewed operation through the approved change process. A successful command alone is not evidence of application health or recoverability.

If any gate is missing or the target is uncertain, stop without changing the database. Do not reset, drop, recreate, schema-push, re-seed, or restore over an existing database as a troubleshooting shortcut. An application rollback does not reverse database changes; recovery must follow a separately tested, data-owner-approved plan.

## Safe local validation

Use only a newly provisioned, explicitly disposable local/CI database with generated test credentials and no production data. Follow the current repository test and migration tooling, inspect the exact command's effects first, and destroy the test fixture only through the test harness that created it. Do not copy a production connection string or secrets into local files, logs, or chat.

For schema review, begin with the current version-controlled Prisma schemas and migration files. For operational policy, use a runbook that has been verified by the responsible owner against the active deployment; the historical deliverable docs are not that runbook.
