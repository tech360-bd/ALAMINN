# Legacy rollback notes — not an approved runbook

> **Unverified historical reference. Do not execute commands from this file or earlier revisions.** It previously assumed a particular release-symlink layout, port, process manager, and database restore tool. The active deployment topology and compatibility of those assumptions are unknown.

No production host, application, database, release, backup, or rollback was accessed or changed during this review. Current release identity, migration ledger, backup availability, and recovery readiness have not been verified.

## Safe decision principles

- Treat application-artifact rollback and database recovery as separate decisions. Switching code does not reverse schema changes or data writes.
- Prefer a reviewed fix-forward when old code is incompatible with additive schema changes. Preserve new data and logs while assessing the exact migration state.
- A database restore can discard writes made after its recovery point. It requires explicit data-owner approval for the exact target and point in time, a verified backup, reviewed data-loss/reconciliation impact, and a tested procedure.
- Never use `db push`, schema reset, re-seeding, destructive reverse SQL, or an unverified restore as a troubleshooting shortcut.
- If target identity, backup integrity, or recovery steps cannot be proven, do not proceed; preserve evidence and escalate to the authorized owner.

[`PHASE-5-DATABASE.md`](./PHASE-5-DATABASE.md) records repository code-level findings and boundaries for isolated recovery rehearsal. It does not verify the active environment or authorize production changes. Use only an owner-approved, environment-specific plan after the actual host, release and data state have been independently verified.
