# Legacy deployment guide — historical notes only

> **Not an approved or verified production runbook.** This document previously described a single-host SQLite/Bun/Caddy deployment, including database push, seed, server-start, and rollback examples. Those assumptions conflict with other repository configurations and have not been confirmed against any active environment.

No production host, application, database, backup, external service, or deployment topology was accessed or changed during this review. The current database provider, server paths, service manager, environment variables, migration state, and restore capability remain unknown.

All former deployment, database-mutation, seed, service-installation, backup, and rollback commands have been removed. Do not copy commands from earlier revisions or use them to initialize or change an existing database. `db push`, migrations, seeding, service restarts, and restores each have distinct effects and require a reviewed, owner-approved plan for the exact environment.

For database drift, guarded tooling, and the evidence still required before live operations, see [`PHASE-5-DATABASE.md`](./PHASE-5-DATABASE.md). That file is review material and does not verify the active deployment or authorize a production operation. Any future release or recovery must use an owner-verified runbook matched to the actual host, database and release artifact.
