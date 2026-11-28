# Rollback notes — historical and unverified

> **Not an approved rollback runbook.** The former procedures assumed a particular cPanel app root, standalone-directory rotation, shell restart files, backup format, MySQL database, restore script, and Passenger manager. Those assumptions have not been verified against any active environment; all runnable commands are removed.

No production host, application artifact, database, backup, restore, or rollback was accessed, changed, or tested during this review. Current release identity, migration state, backup freshness, and recovery capability are unknown.

## Safety principles

- Treat application-artifact rollback and database recovery as separate decisions. Switching code does not reverse schema changes or data writes.
- Prefer a reviewed fix-forward when old code is incompatible with additive schema changes. Preserve new data, transaction logs, and diagnostic evidence while the exact state is assessed.
- A database restore can discard writes made after its recovery point. It requires explicit data-owner approval for the exact target and time, a verified backup, reviewed data-loss/reconciliation impact, and a tested procedure.
- Never use schema push/reset, re-seeding, destructive reverse SQL, or an unverified restore as a troubleshooting shortcut.
- If target identity, backup integrity, or recovery steps cannot be proven, stop and escalate to the authorized owner.

The old timings, backup/table-count claims, verification URLs, and cPanel-specific actions in earlier versions are not current evidence. For code-level database review and isolated-rehearsal boundaries, see [`../PHASE-5-DATABASE.md`](../PHASE-5-DATABASE.md). It does not verify production state or authorize a live operation.
