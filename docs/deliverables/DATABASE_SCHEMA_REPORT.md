# Historical database-schema report — not current evidence

This report is retained by filename only. The model/table counts, provider labels, database name, production host, field descriptions, and migration recommendations in previous versions were a dated snapshot and have not been validated against the current checkout or any live database. Do not use prior `db push`, migration, seed, or deployment examples.

The current source-of-truth schema files are `prisma/schema.prisma` and `prisma/schema.mysql.prisma`; differences should be checked using current schema-parity tests and migration review. Schema validation is not evidence about production data, migration history, backups, or recovery. See [`../PHASE-5-DATABASE.md`](../PHASE-5-DATABASE.md). No production or staging database was accessed or changed during this review.
