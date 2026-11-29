# Database migration notes — review only

> **Not an approved or verified migration runbook.** Previous versions asserted a production MariaDB topology and supplied commands to connect to a production URL, push schema, deploy migrations, seed data, back up, and restore. Those claims and instructions are withdrawn because the active provider, target, migration history, grants, and recovery plan have not been independently verified.

No production or staging database was accessed or changed during this review. Local migration replay and client-parity checks do not establish the schema, data, migration ledger, or engine used by a deployed service.

Do not copy commands from earlier versions, place a production connection string in a shell variable or command line, run `db push` against an existing database, or treat `migrate deploy`, seeding, or restore as routine troubleshooting. First review the exact migration SQL and its compatibility, verify the target and least-privilege grants out of band, rehearse on an isolated representative copy, assess locking and data-loss behavior, and obtain explicit owner/DBA approval with a tested recovery plan.

Repository-level migration findings, provider-specific configs, guarded catalog/backup tooling, and test boundaries are recorded in [`PHASE-5-DATABASE.md`](./PHASE-5-DATABASE.md). That document is review material: its command-line approval flags do not establish target identity, authorization, production state, backup freshness, or recoverability.
