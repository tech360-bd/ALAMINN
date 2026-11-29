# Deployment information — repository review only

> **Not an operational deployment guide.** The repository contains several historical and conflicting deployment artifacts. They do not establish the active host, provider, service manager, network boundary, backup state, release process, or rollback capability. No production or staging environment was inspected or changed for this review. Do not execute deployment, migration, seed, restore, or service-control commands based on this file or other historical docs.

## What this repository can establish

- Source-controlled workflow, proxy, container, and service configuration can be inspected locally.
- Presence of a script or workflow is not proof it is enabled, authorized, or used by a live environment.
- `docs/combined/DEPLOYMENT-BASELINE.md` and `docs/PHASE-5-DATABASE.md` record repository-level observations and explicit evidence limits; neither is a live-state verification.

## Before any separately authorized operation

A qualified owner/operator must identify the exact target out of band, verify the deployed commit and topology, establish the database provider and migration history, review permissions and change impact, and rehearse the proposed change on an isolated copy. Backup and recovery readiness require an independently verified backup and a successful restore rehearsal. Migration, production change, and data recovery require separate explicit authorization for the exact action and target.

Until those prerequisites and evidence are supplied, treat every host-specific value, path, port, script, and workflow in historical documentation as stale. Do not infer that production is reachable, healthy, backed up, or recoverable.

## Safe repository checks

Use CI and disposable local fixtures only. The API integration/security fixture is created by `tests/fixtures/run-api.mjs` and removed when its run ends. See [`tests/README.md`](tests/README.md), [`docs/RELEASE-SAFETY.md`](docs/RELEASE-SAFETY.md), and [`docs/combined/IMPLEMENTATION-STATUS.md`](docs/combined/IMPLEMENTATION-STATUS.md) for current repository evidence. This document deliberately contains no deployment command sequence.
