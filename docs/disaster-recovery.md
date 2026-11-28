# Disaster recovery — review notes only

> **Historical material; not an approved incident or recovery runbook.** Earlier revisions stated specific RTO/RPO targets, described a single-host SQLite deployment, and included cron, backup-pruning, replication, and live-database restore commands. None of those operational claims or assumptions was verified here, so the commands and targets are withdrawn.

No production host, application, database, backup set, off-site copy, scheduler, or recovery operation was accessed, changed, or tested during this review. Current topology, recovery point, backup freshness, retention, RTO/RPO, and restore capability are unknown.

The former instructions to overwrite a live database—including non-interactive `--yes` and piped-confirmation examples—must not be used. An interactive prompt is not owner approval, and restoring an older snapshot can permanently discard subsequent writes. Repository scripts and checksums do not by themselves prove a restorable, complete, or correct recovery point.

Before any future recovery, an authorized owner and database operator must establish exact source and destination identity out of band; approve the recovery point and expected data loss; preserve logs and current state; verify a backup and rehearse the procedure on an isolated target; then document reconciliation, service validation, and sign-off. If isolation or authorization cannot be established, stop and escalate.

See [`PHASE-5-DATABASE.md`](./PHASE-5-DATABASE.md) for repository-level code review and guarded isolated-rehearsal boundaries. It is not evidence of production backup status and does not authorize a live operation. This file intentionally contains no runnable production backup, restore, scheduler, or recovery commands.
