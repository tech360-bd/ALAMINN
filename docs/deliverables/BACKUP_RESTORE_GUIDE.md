# Backup and restore — historical notes only

> **Unverified historical material; not an approved backup or restore runbook.** The former examples named a production database and included cron, backup, retention, synchronization, and restore commands. Those steps are intentionally omitted: the live database target, scripts, backup set, storage paths, retention behavior, and recovery procedure were not verified. Do not execute commands from earlier copies of this guide or treat an interactive confirmation as authorization.

## Verification status

No production database was accessed. No production backup, restore, retention cleanup, or off-site sync was run or tested during this review. The current production provider, target, backup freshness, backup integrity, off-site copy, and restoration capability remain unknown.

Repository scripts such as `scripts/backup.sh`, `scripts/restore.sh`, and `scripts/verify-backup.sh` are code to review—not verified operational procedures. In particular, a backup job may prune older files, a restore can overwrite current data, and file/checksum validation does not prove a database can be restored or that its contents are correct. The previous claims about table counts, retention periods, rollback behavior, cron schedules, and cPanel paths are unverified and are not repeated as facts here.

## Minimum gates for an isolated restore test

Use an explicitly authorized, isolated staging/scratch environment whose database, credentials, storage, and network access are demonstrably separate from production. Before testing, the responsible owner and operator must:

- identify and verify the exact backup artifact, source, timestamp, checksum, encryption, and access permissions;
- inspect the current restore implementation and confirm its target-selection behavior, overwrite scope, failure handling, logging, temporary credential handling, and cleanup effects;
- confirm the isolated destination is disposable, empty as expected, and cannot resolve to or write to production;
- preserve a verified pre-test snapshot and define how it will be retained; do not automatically delete it;
- document expected schema/migration history and independent application/data checks; a matching table count or successful exit alone is insufficient;
- agree on stop conditions, incident contacts, evidence handling, and explicit cleanup authorization.

If isolation, authorization, or target identity cannot be proven, the restore test is blocked. Do not substitute production as a test target. Never use a restore as a routine deployment rollback: it may discard valid data created after the backup. A production recovery requires separate, explicit data-owner approval for the exact target and recovery point, a verified pre-change backup, reviewed data-loss impact, and a tested restoration/reconciliation plan.

## Safe review boundaries

- Review backup and restore code statically before proposing an operation.
- Keep credentials in the approved secret manager or protected runtime environment; never place them in command arguments, documentation, logs, or chat.
- Treat deletion, pruning, and synchronization options that remove destination files as destructive; require a separately reviewed retention and recovery plan.
- Do not publish backup contents or aggregate reports unless their data sensitivity has been reviewed.

This file intentionally provides no runnable production backup, restore, cron, retention, or off-site synchronization commands. Obtain an owner-verified runbook for the actual deployment before any operational action.
