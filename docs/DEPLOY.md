# Legacy deployment design — not an operational runbook

> **Status: unverified historical proposal. Do not execute or use for production decisions.** This file previously described a hypothetical Ubuntu/PostgreSQL/Redis/Caddy/systemd topology. Other repository files describe incompatible providers and service managers. None of those files establishes the active deployment topology.

No production host, application, proxy, database, backup, scheduler, or external service was accessed or changed during this review. The live provider, server, credentials, process manager, migration history, release artifact, and recovery readiness remain unknown.

The former install, database, seed, systemd, firewall, backup, deploy, and rollback commands have been removed. In particular, do not use commands copied from earlier revisions to install packages, open ports, create accounts, mutate schemas, seed data, switch releases, or restore a database.

Before any future change, the authorized owner must identify and verify the exact target out of band, reconcile the deployed release and database provider, review the current migration and command effects, and approve a tested recovery plan. A backup or checksum alone does not prove that a restore works. A code rollback does not reverse a data migration; restoring an older database may discard later writes.

For repository-level database safety findings and guarded test/recovery tooling, see [`PHASE-5-DATABASE.md`](./PHASE-5-DATABASE.md). It is review material, not authorization to operate on a live target. [`DEPLOYMENT_RUNBOOK.md`](./DEPLOYMENT_RUNBOOK.md) is an approval-gated proposal, not a verified host-specific procedure.
