# Legacy backup and restore notes — retired

> **Not an approved backup, restore, retention, or disaster-recovery runbook.** This historical document contained runnable backup, cron, pruning, and live-database replacement examples. They are intentionally removed because their paths, assumptions, target-selection behavior, data-loss impact, and compatibility with current scripts were not verified.

No production database, backup artifact, storage location, retention job, off-site copy, or restoration was accessed or tested during this review. The current provider, backup freshness, integrity, ownership, retention, and recoverability remain unknown.

The repository's legacy shell entry points fail closed. Current database tooling has different safeguards and is not an authorization to operate on a live target. Read [`PHASE-5-DATABASE.md`](./PHASE-5-DATABASE.md) for code-level review notes and the boundaries of isolated backup/restore rehearsal; its approval gates do not establish target identity or owner approval.

A production recovery requires a separately authorized incident/change plan that identifies the exact source and destination, recovery point, write freeze or reconciliation strategy, verified backup, data-loss impact, and tested recovery steps. Never treat a restore as routine deployment rollback: an older snapshot can discard valid writes made after it. If target identity or isolation is uncertain, stop.

This file provides no runnable production backup, restore, cron, retention, or off-site synchronization commands. No claim in this file should be taken as evidence that a backup exists or that restoration has been proven.
