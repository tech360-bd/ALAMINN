# Provider-specific migration histories — review only

SQLite/libSQL and MySQL/MariaDB migration histories are separate and must not be interchanged. The committed schemas and migration SQL are repository artifacts, not evidence of the active database provider, current migration history, live schema, or data state.

**Do not run migration, schema-push, reset, seed, import, backup, restore, or verification commands against a shared or production database based on this file.** No live database was accessed or modified for the current review. Historical deployments may have used schema push or a different baseline; a local Prisma validation cannot resolve that drift.

For code changes, review `prisma/schema.prisma`, `prisma/schema.mysql.prisma`, provider-specific migration directories, and the schema-parity tests. Replay migration histories only into newly generated, isolated disposable databases with synthetic data. Provider runtime compatibility and existing-database migration safety require a separately authorized migration review and rehearsal against an isolated copy; passing SQLite replay is not MySQL evidence.

See [`../../docs/PHASE-5-DATABASE.md`](../../docs/PHASE-5-DATABASE.md) for the repository-level evidence matrix and explicit limitations. This document contains no executable migration sequence.
