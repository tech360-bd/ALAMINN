# Release and database safety — repository review only

> This document is not a deployment or recovery runbook. No production host, staging service, live database, backup, restore, deployment, credential, or external provider was accessed or changed for this review. Workflow/script presence does not establish an active environment or authorize any operation.

## Current repository boundary

- Checked-in deploy/proxy/database configurations may conflict or be stale; actual topology and data state are unknown.
- CI, a successful local build, disposable SQLite tests, and schema validation do not prove live provider connectivity, migration compatibility, backup/restore, rollback, or production acceptance.
- Use `npm run test:disposable` only with its internally created test database and credentials. Do not target an existing database or service.
- Source-collection code now uses the approved HTTPS/DNS-pinned fetch boundary; provider permission and deployed network policy have not been verified.
- Social publisher recovery moves stale in-flight claims to operator review rather than automatically resending; no real provider post has been made.

## Required owner-reviewed evidence before any release or recovery

A qualified owner/operator must independently identify the exact target and deployed release, review current network/provider/database configuration, assess schema/data impact, verify a backup by restoring it to an isolated copy, rehearse migrations on that copy, define recovery and reconciliation impact, and approve the exact action. A production database/data recovery requires separate explicit authorization. Do not use repository docs to infer an environment, backup, or rollback capability.

For current source-level migration findings, see [`PHASE-5-DATABASE.md`](PHASE-5-DATABASE.md). For reproducible local results and product gaps, see [`combined/IMPLEMENTATION-STATUS.md`](combined/IMPLEMENTATION-STATUS.md).