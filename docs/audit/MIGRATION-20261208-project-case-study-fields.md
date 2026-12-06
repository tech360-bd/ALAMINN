# Migration safety review — `20261208000000_project_case_study_fields`

| | |
| --- | --- |
| **Migration** | `20261208000000_project_case_study_fields` (one directory per engine) |
| **Reviewed** | 2026-12-06 |
| **What was done** | Repository review, static checks of both schemas and both migration files, and a rehearsal on SQLite copies. |
| **What was not done** | No production database was accessed. MySQL was **not executed** — no MySQL or MariaDB server exists in the review environment. |
| **Status** | Rehearsed on SQLite (upgrade, fresh setup and rollback). MySQL is checked statically only. |
| **Production** | **Not applied.** A production run needs separate authorisation, a verified backup and a rehearsal on a restored copy of the production database. |

This review is evidence about the repository and about local copies. It is not
evidence that any live database is safe to migrate.

---

## 1. What the migration does

It adds sixteen nullable columns to `Project`. Nothing else changes: no table,
row or existing column is dropped, renamed or rewritten, and the legacy
comma-separated `gallery` column is left as it is.

| Column | SQLite | MySQL |
| --- | --- | --- |
| `objectives` | `TEXT` | `LONGTEXT NULL` |
| `modules` | `TEXT` | `LONGTEXT NULL` |
| `challenges` | `TEXT` | `LONGTEXT NULL` |
| `roadmap` | `TEXT` | `LONGTEXT NULL` |
| `coverAlt` | `TEXT` | `VARCHAR(500) NULL` |
| `coverFocus` | `TEXT` | `VARCHAR(191) NULL` |
| `coverCaption` | `TEXT` | `VARCHAR(500) NULL` |
| `coverRatio` | `TEXT` | `VARCHAR(191) NULL` |
| `heroImage` | `TEXT` | `VARCHAR(500) NULL` |
| `heroAlt` | `TEXT` | `VARCHAR(500) NULL` |
| `heroFocus` | `TEXT` | `VARCHAR(191) NULL` |
| `heroCaption` | `TEXT` | `VARCHAR(500) NULL` |
| `heroRatio` | `TEXT` | `VARCHAR(191) NULL` |
| `heroMobileImage` | `TEXT` | `VARCHAR(500) NULL` |
| `heroMobileAlt` | `TEXT` | `VARCHAR(500) NULL` |
| `galleryItems` | `TEXT` | `MEDIUMTEXT NULL` |

- **SQLite** — sixteen separate `ALTER TABLE "Project" ADD COLUMN "…" TEXT;` statements.
- **MySQL** — one `ALTER TABLE \`Project\`` statement with sixteen `ADD COLUMN … NULL` clauses.
- No `DROP`, `TRUNCATE`, `DELETE FROM`, `UPDATE`, `NOT NULL` or `DEFAULT` appears in either file. `tests/unit/project-schema.test.ts` fails if one is introduced.

### Why `galleryItems` is `MEDIUMTEXT` on MySQL

A MySQL `TEXT` column holds 65,535 bytes. A full gallery (24 pictures) whose
descriptions use a three-byte script is larger than that, and MySQL would
refuse the save. `tests/unit/project-schema.test.ts` builds that worst case and
shows it is larger than 65,535 bytes and smaller than 16,777,215 bytes, the
`MEDIUMTEXT` limit. SQLite `TEXT` has no length limit, so it is unchanged.

The same test estimates the declared size of a MySQL `Project` row (every
`VARCHAR` at four bytes a character, every text column as a pointer) and
requires it to stay under the 65,535-byte row limit that InnoDB checks at
`ALTER TABLE` time.

---

## 2. Position in the migration history

| Engine | Directories | Last directory |
| --- | --- | --- |
| SQLite | 26 | `20261208000000_project_case_study_fields` |
| MySQL | 23 | `20261208000000_project_case_study_fields` |

- The directory names are in ascending order in both engines.
- `tests/unit/service-review-schema-contract.test.ts` pins the last six
  directories of each engine and requires the numeric prefixes to increase.
- The two engines do **not** carry the same list. SQLite has three directories
  MySQL does not (`20261019000000_social_command_center`,
  `20261020000000_higher_study_monitoring`, `20261102010000_schema_alignment`),
  and the UCI staff messaging migration has a different timestamp in each
  (`20261119010000_…` in SQLite, `20261111120000_…` in MySQL).
- `20261207000000_journal_visibility_and_covers` comes immediately before this
  migration in both engines. It has also been applied to the local sandbox only.

---

## 3. Compatibility

### SQLite / libSQL

Executed. See sections 4 to 6. The rehearsal used SQLite 3.45.1 through
`@libsql/client` 0.18.0.

### MySQL / MariaDB

**Not executed.** The following static checks passed; none of them is evidence
of runtime compatibility.

- `node scripts/prisma-generate.mjs validate mysql` — schema valid.
- `node scripts/prisma-generate.mjs validate sqlite` — schema valid.
- `tests/unit/mysql-schema-compatibility.test.ts` — both schemas declare the
  same models and fields.
- `tests/unit/project-schema.test.ts` — the sixteen columns, their nullability,
  the `MEDIUMTEXT` capacity and the row-size estimate.
- The migration file was read line by line.

A MySQL rehearsal needs a disposable MySQL or MariaDB server, a restored copy
of the existing database and the same three rehearsals (upgrade, fresh setup,
rollback) that were run on SQLite.

---

## 4. Existing records — upgrade rehearsal (SQLite)

A copy of the pre-migration sandbox database was made, the migration was
applied to the copy, and the copy was compared with the original.

| Check | Result |
| --- | --- |
| Statements applied | 16 |
| `Project` rows before / after | 6 / 6 |
| `Project` columns before / after | 29 / 45 |
| Columns added | exactly the 16 expected, all nullable, no default |
| Original values changed | 0 (every original column of every row compared) |
| New columns holding a value | 0 |
| Row counts of other tables | unchanged (Article 6, CaseStudy 3, Inquiry 3, Contact 4, User 2, MediaAsset 13, AuditLog 1402) |
| `PRAGMA integrity_check` before / after | ok / ok |
| `PRAGMA foreign_key_check` before / after | 0 / 0 violations |
| Write and read of the new columns | works |

The sandbox database itself carries no `_prisma_migrations` table; the
migration was applied to it by running the SQL statements directly. A
production run through `prisma migrate deploy` is a different path and depends
on the history recorded in the target database.

---

## 5. Fresh setup rehearsal (SQLite)

An empty database was built by applying every SQLite migration in directory
order.

| Check | Result |
| --- | --- |
| Migrations applied | 26 |
| Last migration | `20261208000000_project_case_study_fields` |
| Tables | 169 |
| `Project` columns | 45 |
| New columns present and nullable | yes |
| `PRAGMA integrity_check` | ok |
| Insert and read of a project with the new columns | works |
| Every database column declared in `prisma/schema.prisma` | yes |

The comparison script also reports one token, `model`, as "in the schema but
not in the database". That is the first word of the `model Project {` line in
its text scan, not a column.

---

## 6. Rollback rehearsal (SQLite)

The copy was migrated, a value was written into three of the new columns, and
the sixteen columns were then dropped with
`ALTER TABLE "Project" DROP COLUMN "…";`.

| Check | Result |
| --- | --- |
| Columns dropped | 16 |
| `Project` columns after rollback | 29, identical to the original in name, type, nullability, default and order |
| `Project` rows before / after | 6 / 6 |
| Original values changed | 0 |
| `PRAGMA integrity_check` | ok |
| `PRAGMA foreign_key_check` | 0 violations |
| Row counts of other tables | unchanged |

**A rollback loses whatever was written into the new columns.** In the
rehearsal the three values written after the migration were gone afterwards,
as expected. That is why a backup is required before the migration, not after
it.

---

## 7. What these rehearsals do not prove

- They say nothing about a production database, its engine, its migration
  history or its data.
- They say nothing about MySQL, which was not executed.
- They do not cover a database that is being written to while the migration
  runs.
- They do not cover a `Project` table with a different shape from the sandbox
  copy (for example a table that already has a column with one of these names).

`prisma/migrations/README.md` states that the committed schemas and migration
SQL are repository artifacts, not evidence of the active provider, the current
migration history, the live schema or the data state, and that historical
deployments may have used schema push or a different baseline.

---

## 8. Backup requirements

Before any production run:

1. **Identify the engine and the recorded history.** Confirm which engine the
   production database runs and what its `_prisma_migrations` table (or
   equivalent) contains. Do not assume they match this repository.
2. **Take a full backup.**
   - SQLite: stop the application, or use the online backup API / `VACUUM INTO`,
     and copy the database file.
   - MySQL: a logical dump (`mysqldump --single-transaction --routines
     --triggers --events --hex-blob`) or a physical backup.
3. **Prove the backup restores.** Restore it into an isolated database, open
   it, and compare row counts for `Project` and the other content tables.
4. **Record the checksum** of the backup and the time it was taken.
5. **Keep the backup** until the application has been verified with the new
   columns and the owner has accepted the result.

---

## 9. Rollback

The migration is additive, so two rollbacks are possible.

- **Application only.** The previous application code ignores the extra
  nullable columns and keeps working against the migrated schema. This is the
  least risky rollback and needs no database change.
- **Schema.** Drop the sixteen columns.
  - MySQL:
    ```sql
    ALTER TABLE `Project`
      DROP COLUMN `objectives`, DROP COLUMN `modules`, DROP COLUMN `challenges`,
      DROP COLUMN `roadmap`, DROP COLUMN `coverAlt`, DROP COLUMN `coverFocus`,
      DROP COLUMN `coverCaption`, DROP COLUMN `coverRatio`, DROP COLUMN `heroImage`,
      DROP COLUMN `heroAlt`, DROP COLUMN `heroFocus`, DROP COLUMN `heroCaption`,
      DROP COLUMN `heroRatio`, DROP COLUMN `heroMobileImage`,
      DROP COLUMN `heroMobileAlt`, DROP COLUMN `galleryItems`;
    ```
  - SQLite: sixteen `ALTER TABLE "Project" DROP COLUMN "…";` statements, one
    per column. This was rehearsed (section 6) and left the table identical to
    the original. It needs SQLite 3.35 or newer, or libSQL.
  - **Both lose every value written into the new columns.** Restore the backup
    if that content matters.

---

## 10. Pre-flight checklist for a production run

Not done here. Each step needs the owner's authorisation.

- [ ] Engine and recorded migration history confirmed against this repository.
- [ ] `20261207000000_journal_visibility_and_covers` reviewed the same way, since it precedes this migration.
- [ ] Backup taken, restored into an isolated database and verified.
- [ ] Upgrade, fresh-setup and rollback rehearsals run on that restored copy.
- [ ] For MySQL: the three rehearsals run on a disposable MySQL or MariaDB server.
- [ ] Maintenance window agreed; application stopped or writes paused.
- [ ] Migration applied; `Project` row count and the sixteen columns checked.
- [ ] Application verified; backup retained.

---

## 11. Evidence

| Item | Where |
| --- | --- |
| Migration SQL | `prisma/migrations/sqlite/20261208000000_project_case_study_fields/migration.sql`, `prisma/migrations/mysql/20261208000000_project_case_study_fields/migration.sql` |
| Schemas | `prisma/schema.prisma`, `prisma/schema.mysql.prisma` |
| Static tests | `tests/unit/project-schema.test.ts`, `tests/unit/mysql-schema-compatibility.test.ts`, `tests/unit/service-review-schema-contract.test.ts`, `tests/unit/schema-parity.test.ts` |
| Field limits used by the capacity test | `src/lib/projects/fields.ts`, `src/lib/journal/fields.ts` |
| Migration policy | `prisma/migrations/README.md` |
| Rehearsal scripts and outputs | outside the repository (local scratch): upgrade, fresh setup, rollback |
| Sandbox database | local SQLite file; a pre-migration copy was the source of the upgrade and rollback rehearsals |
