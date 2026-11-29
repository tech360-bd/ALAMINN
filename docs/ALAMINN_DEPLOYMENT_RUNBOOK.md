# Historical deployment inventory — unverified

> **Not a deployment runbook.** Previous revisions described repository configuration as a verified production topology and listed concrete ports, process managers, server paths, schedulers, and deployment flows. Those were repository-level or historical assumptions, not verified evidence of the active environment; they are withdrawn here.

No production host, service, database, backup, scheduler, or external integration was accessed or changed during this review. Active topology, credentials, migration state, release identity, and rollback readiness remain unknown.

This file intentionally contains no production deployment, restart, migration, seed, backup, restore, or rollback commands. Do not use earlier copies as operational instructions. Repository configuration is not proof of what is deployed.

Before any operation, the authorized owner must verify the exact target and current release out of band, reconcile conflicting provider and service-manager configurations, review command side effects, and approve a staged rehearsal plus data-recovery plan. See [`PHASE-5-DATABASE.md`](./PHASE-5-DATABASE.md) for repository-level database safety findings and [`DEPLOYMENT_RUNBOOK.md`](./DEPLOYMENT_RUNBOOK.md) for an approval-gated proposal; neither establishes live readiness or grants production authorization.
