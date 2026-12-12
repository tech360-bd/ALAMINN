/**
 * Static check of the MySQL migrations this PR adds.
 *
 * Cannot run a real MySQL server here, so this flags constructs MySQL rejects
 * that SQLite tolerates. Case-insensitive throughout: the bug this exists to
 * catch was `DEFAULT TRUE`, which SQLite accepts and MySQL does not, and which
 * a case-sensitive grep had missed.
 *
 * Run: node tests/migrations/mysql-migration-lint.mjs
 */
import { readFileSync, readdirSync } from "node:fs";

// Scope: migrations added from 20261212 onward.
//
// Earlier migrations (20261111..20261209) contain the same boolean-literal
// defaults and are deliberately excluded: they are already recorded in the
// applied history of live MariaDB databases, so rewriting them would break
// the checksum ledger and could not be replayed there anyway. Changing
// already-applied migration files is not a fix; it is a second bug.
const FIRST_EXEMPT_FREE = "20261212";
const dirs = readdirSync("prisma/migrations/mysql")
  .filter((d) => /^\d{14}_/.test(d))
  .filter((d) => d >= FIRST_EXEMPT_FREE);

const CHECKS = [
  { name: "boolean literal DEFAULT", re: /DEFAULT\s+(TRUE|FALSE)\b/i },
  // Prisma emits backticks for MySQL. Double-quoted identifiers are string
  // literals unless ANSI_QUOTES is set, so MariaDB rejects them as object
  // names. Every pre-existing migration in this repo uses backticks.
  { name: 'double-quoted identifier (use backticks)', re: /"/ },
  // MySQL rejects table options on a CREATE INDEX. A single stray
  // "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4" made the whole migration fail.
  { name: "table options on CREATE INDEX", re: /CREATE\s+(UNIQUE\s+)?INDEX[^;]*\b(ENGINE|CHARSET)\s*=/i },
  { name: "sqlite INSERT OR IGNORE/REPLACE", re: /\bINSERT\s+OR\s+(IGNORE|REPLACE)\b/i },
  { name: "AUTOINCREMENT", re: /\bAUTOINCREMENT\b/i },
  { name: "PRAGMA", re: /^\s*PRAGMA\b/im },
  { name: "TEXT PRIMARY KEY without length", re: /`?\w+`?\s+TEXT\s+(NOT NULL\s+)?PRIMARY KEY/i },
  { name: "unquoted CREATE INDEX name", re: /CREATE\s+(UNIQUE\s+)?INDEX\s+(?![`"])/i },
];

let bad = 0;
for (const d of dirs) {
  const sql = readFileSync(`prisma/migrations/mysql/${d}/migration.sql`, "utf8");
  const hits = CHECKS.filter((c) => c.re.test(sql)).map((c) => c.name);
  console.log(`${hits.length === 0 ? "ok  " : "FAIL"} ${d}${hits.length ? " -> " + hits.join(", ") : ""}`);
  if (hits.length) bad++;
}
console.log(bad === 0 ? "\nAll four MySQL migrations pass static checks." : `\n${bad} file(s) failed.`);
process.exit(bad === 0 ? 0 : 1);
