# Production verification planning — review checklist only

> **Not an executable test plan.** No production host, service, database, backup, external provider, or deployment was accessed or changed during this review. The current deployment topology and production state are unverified.

Earlier revisions included commands for package installation, Prisma generation, build, Docker migrations, starting containers, and HTTP probes. Those commands are removed because the effective environment, database target, volume state, migration compatibility, and side effects were not verified. Do not run them against production or a host that may contain production data.

Before a future approved verification, the owner should:

1. Identify the exact environment and commit/release out of band; establish that tests cannot reach production data or credentials.
2. Provision a disposable, isolated target and review whether build, Docker, migration, seed, health, and graceful-shutdown checks can write data or call external services.
3. Use short-lived test credentials and mocked or sandbox providers; do not put secrets in shell history, command arguments, logs, or this repository.
4. Run repository-local validation and disposable tests separately from any environment-specific rehearsal.
5. Record results as local/CI/staging evidence only, and obtain explicit owner approval before a live operation.

A passing local build, unit suite, or disposable database test does not establish production readiness, active topology, data state, backup freshness, or recoverability. See [`PHASE-5-DATABASE.md`](./PHASE-5-DATABASE.md) for repository-level DB safeguards and remaining live-environment evidence requirements.
