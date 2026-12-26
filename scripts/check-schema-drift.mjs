#!/usr/bin/env node
/**
 * Structural schema-drift checker (used by .github/workflows/ci.yml).
 * ---------------------------------------------------------------------------
 * Replays the checked-in migrations and compares the resulting structure —
 * tables, columns, declared types, nullability, indexes and foreign keys —
 * against the checked-in Prisma schema. Exits 1 with an itemised list when
 * they diverge, 0 when they match.
 *
 * Column DEFAULTS are deliberately not compared. In this codebase @default
 * is predominantly a Prisma-client-side default: the hand-written migrations
 * intentionally omit most DB defaults (e.g. `@default("")` on String fields),
 * the two provider schemas themselves differ in defaults (79 vs 39
 * `@default("")` occurrences), and tests/unit/schema-parity.test.ts ignores
 * defaults by design. `prisma migrate diff --exit-code` cannot express that
 * convention (it flags every default-only difference), which is why this
 * checker exists. Index *names* and FK *actions* are likewise ignored —
 * names/actions are cosmetic here; the columns/uniqueness/endpoints are
 * structural. MySQL string WIDTHS are likewise not compared (varchar(n)
 * lengths, text vs longtext): schema.mysql.prisma @db widths are
 * bulk-applied (191/500) and never tracked the migrated DDL (30..2048);
 * the storage class (varchar/char/text/int/bool/datetime/json) is what is
 * structural — and SQLite text has no widths at all.
 *
 * Usage:
 *   node scripts/check-schema-drift.mjs sqlite   # replay migrations locally
 *   node scripts/check-schema-drift.mjs mysql    # introspect DATABASE_URL DB
 * The mysql mode refuses non-loopback hosts (mirrors ci-mysql-smoke.mjs) and
 * expects the migrations to have been applied already (CI runs
 * `db:migrate:release` against the runtime database first).
 */
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const SQLITE_TYPES = {
  String: "TEXT",
  Int: "INTEGER",
  BigInt: "BIGINT",
  Boolean: "BOOLEAN",
  Float: "REAL",
  DateTime: "DATETIME",
  Json: "JSONB",
};

function mysqlTypeFamily(prismaType, dbAnnotation) {
  // Families are deliberately width-less for strings: schema.mysql.prisma
  // @db.VarChar(n)/@db.Text/@db.LongText annotations are bulk-applied
  // (191/500) and do NOT track the migrated DDL widths (30..2048), the
  // project parity contract ignores @db annotations, and SQLite text has
  // no widths at all. What is structural is the storage class:
  // varchar vs char vs text-family vs int vs tinyint(1) vs datetime/json.
  switch (prismaType) {
    case "Int":
      return "int";
    case "BigInt":
      return "bigint";
    case "Boolean":
      return "tinyint(1)";
    case "Float":
      return "double";
    case "DateTime":
      return "datetime";
    case "Json":
      return "json";
    case "String": {
      if (/@db\.Char\(/.test(dbAnnotation ?? "")) return "char";
      if (/@db\.(?:LongText|MediumText|Text|TinyText)\b/.test(dbAnnotation ?? "")) return "text";
      return "varchar"; // includes Prisma's unannotated-String default
    }
    default:
      return prismaType.toLowerCase();
  }
}

/**
 * Parse a Prisma schema into the normalised expected structure:
 * Map<table, { columns: Map<col,{type,nullable}>, indexes: Set<sig>, fks: Set<sig> }>
 * `type` is the provider-specific family string (see SQLITE_TYPES /
 * mysqlTypeFamily). Index sig = "U|a,b" / "I|a,b"; FK sig = "col->Table.col".
 */
export function parsePrismaSchema(text, provider) {
  const blocks = [...text.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)];
  const modelNames = new Set(blocks.map((m) => m[1]));
  const tableOfModel = new Map();
  const parsed = new Map();

  for (const [, modelName, body] of blocks) {
    const table = body.match(/@@map\("([^"]+)"\)/)?.[1] ?? modelName;
    tableOfModel.set(modelName, table);
    const columns = new Map();
    const fieldToColumn = new Map();
    const pendingRelations = [];
    const indexSpecs = [];

    for (const rawLine of body.split("\n")) {
      const line = rawLine.trim();
      if (!line || line.startsWith("//")) continue;
      if (line.startsWith("@@")) {
        const kind = line.match(/^@@(index|unique)\(\[([^\]]*)\]/);
        if (kind) {
          const fields = kind[2]
            .split(",")
            .map((f) => f.trim().split(/\s+/)[0])
            .filter(Boolean);
          indexSpecs.push({ unique: kind[1] === "unique", fields });
        }
        continue;
      }
      const field = line.match(/^(\w+)\s+(\w+)(\[\]|\?)?\s*(.*)$/);
      if (!field) continue;
      const [, fieldName, type, modifier, rest] = field;
      const column = line.match(/@map\("([^"]+)"\)/)?.[1] ?? fieldName;
      fieldToColumn.set(fieldName, column);
      if (modelNames.has(type)) {
        const rel = rest.match(/@relation\(([^)]*)\)/);
        const fields = rel?.[1].match(/fields:\s*\[([^\]]*)\]/)?.[1];
        const references = rel?.[1].match(/references:\s*\[([^\]]*)\]/)?.[1];
        if (fields && references) {
          pendingRelations.push({
            fromFields: fields.split(",").map((s) => s.trim()).filter(Boolean),
            refModel: type,
            refFields: references.split(",").map((s) => s.trim()).filter(Boolean),
          });
        }
        continue;
      }
      if (modifier === "[]") {
        throw new Error(`scalar list field ${modelName}.${fieldName} is not supported by the drift checker`);
      }
      columns.set(column, {
        type: provider === "mysql" ? mysqlTypeFamily(type, rest) : (SQLITE_TYPES[type] ?? type.toUpperCase()),
        nullable: modifier === "?",
      });
      if (/@unique\b/.test(rest)) indexSpecs.push({ unique: true, fields: [fieldName] });
      if (/@id\b/.test(rest)) {
        columns.get(column).nullable = false;
        columns.get(column).pk = true;
      }
    }

    parsed.set(table, { columns, indexSpecs, pendingRelations, fieldToColumn, modelName });
  }

  // Second pass: resolve index field names and FK endpoints to column/table names.
  const expected = new Map();
  for (const [table, info] of parsed) {
    const indexes = new Set(
      info.indexSpecs.map(({ unique, fields }) => {
        const cols = fields.map((f) => info.fieldToColumn.get(f) ?? f);
        return `${unique ? "U" : "I"}|${cols.join(",")}`;
      }),
    );
    const fks = new Set();
    for (const rel of info.pendingRelations) {
      const refTable = tableOfModel.get(rel.refModel);
      const refInfo = parsed.get(refTable);
      rel.fromFields.forEach((fromField, i) => {
        const fromCol = info.fieldToColumn.get(fromField) ?? fromField;
        const refField = rel.refFields[i];
        const refCol = refInfo?.fieldToColumn.get(refField) ?? refField;
        fks.add(`${fromCol}->${refTable}.${refCol}`);
      });
    }
    for (const col of info.columns.values()) {
      if (col.pk) col.nullable = false;
    }
    expected.set(table, { columns: info.columns, indexes, fks });
  }
  return expected;
}

/** Compare expected (from schema) with actual (from a database). Returns drift lines. */
export function compareStructures(expected, actual) {
  const drift = [];
  const ignored = new Set(["_prisma_migrations", "sqlite_sequence"]);
  for (const table of expected.keys()) {
    if (!actual.has(table)) drift.push(`missing table in database: ${table}`);
  }
  for (const table of actual.keys()) {
    if (!ignored.has(table) && !expected.has(table)) drift.push(`unexpected table in database: ${table}`);
  }
  for (const [table, exp] of expected) {
    const act = actual.get(table);
    if (!act) continue;
    for (const [col, expCol] of exp.columns) {
      const actCol = act.columns.get(col);
      if (!actCol) {
        drift.push(`${table}.${col}: missing column in database`);
        continue;
      }
      if (actCol.type !== expCol.type) {
        drift.push(`${table}.${col}: type mismatch schema=${expCol.type} database=${actCol.type}`);
      }
      if (actCol.nullable !== expCol.nullable) {
        drift.push(
          `${table}.${col}: nullability mismatch schema=${expCol.nullable ? "nullable" : "not null"} database=${actCol.nullable ? "nullable" : "not null"}`,
        );
      }
    }
    for (const col of act.columns.keys()) {
      if (!exp.columns.has(col)) drift.push(`${table}.${col}: unexpected column in database`);
    }
    for (const sig of exp.indexes) {
      if (!act.indexes.has(sig)) drift.push(`${table}: missing index ${sig}`);
    }
    for (const sig of act.indexes) {
      if (!exp.indexes.has(sig)) drift.push(`${table}: unexpected index ${sig}`);
    }
    for (const sig of exp.fks) {
      if (!act.fks.has(sig)) drift.push(`${table}: missing foreign key ${sig}`);
    }
    for (const sig of act.fks) {
      if (!exp.fks.has(sig)) drift.push(`${table}: unexpected foreign key ${sig}`);
    }
  }
  return drift;
}

function actualFromSqlite(db) {
  const actual = new Map();
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((r) => r.name);
  for (const table of tables) {
    const columns = new Map();
    for (const col of db.prepare(`PRAGMA table_info("${table}")`).all()) {
      columns.set(col.name, {
        type: (col.type || "").toUpperCase(),
        nullable: col.notnull === 0 && col.pk === 0,
      });
    }
    const indexes = new Set();
    for (const idx of db.prepare(`PRAGMA index_list("${table}")`).all()) {
      if (idx.origin === "pk") continue;
      const cols = db
        .prepare(`PRAGMA index_info("${idx.name}")`)
        .all()
        .sort((a, b) => a.seqno - b.seqno)
        .map((r) => r.name);
      indexes.add(`${idx.unique ? "U" : "I"}|${cols.join(",")}`);
    }
    const fks = new Set(
      db
        .prepare(`PRAGMA foreign_key_list("${table}")`)
        .all()
        .map((fk) => `${fk.from}->${fk.table}.${fk.to}`),
    );
    actual.set(table, { columns, indexes, fks });
  }
  return actual;
}

function runSqlite() {
  const dir = mkdtempSync(join(tmpdir(), "alaminn-drift-"));
  const dbPath = join(dir, "replay.db");
  const db = new DatabaseSync(dbPath);
  try {
    const migDir = "prisma/migrations/sqlite";
    const entries = readdirSync(migDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      db.exec(readFileSync(join(migDir, entry.name, "migration.sql"), "utf8"));
    }
    const expected = parsePrismaSchema(readFileSync("prisma/schema.prisma", "utf8"), "sqlite");
    const drift = compareStructures(expected, actualFromSqlite(db));
    return { expected, drift };
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function runMysql() {
  const url = process.env.DATABASE_URL ?? "";
  const parsed = new URL(url);
  if (!/^mysqls?:$/.test(parsed.protocol)) throw new Error("DATABASE_URL must be a mysql:// URL for the mysql drift check");
  if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(parsed.hostname)) {
    throw new Error(`refusing non-loopback DATABASE_URL host "${parsed.hostname}"`);
  }
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaMariaDb } = await import("@prisma/adapter-mariadb");
  const adapter = new PrismaMariaDb({
    host: parsed.hostname.replace(/^\[|\]$/g, ""),
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.replace(/^\//, "")),
    connectionLimit: 2,
    minimumIdle: 0,
    connectTimeout: 3_000,
    acquireTimeout: 10_000,
    socketTimeout: 20_000,
    queryTimeout: 15_000,
    charset: "utf8mb4",
  });
  const db = new PrismaClient({ adapter });
  try {
    const rows = (r) => (Array.isArray(r) ? r : [r]);
    const tableRows = rows(
      await db.$queryRawUnsafe(
        "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'",
      ),
    );
    const actual = new Map();
    for (const t of tableRows) actual.set(t.name, { columns: new Map(), indexes: new Set(), fks: new Set() });
    const colRows = rows(
      await db.$queryRawUnsafe(
        `SELECT TABLE_NAME AS \`table\`, COLUMN_NAME AS name, DATA_TYPE AS dataType, COLUMN_TYPE AS columnType,
                CHARACTER_MAXIMUM_LENGTH AS charLen, IS_NULLABLE AS isNullable, COLUMN_KEY AS colKey
         FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`,
      ),
    );
    for (const c of colRows) {
      const target = actual.get(c.table);
      if (!target) continue;
      let type = String(c.dataType).toLowerCase();
      // Width-less families, mirroring mysqlTypeFamily (see its rationale):
      // varchar(n)/char(n) -> varchar/char; all text widths -> text.
      if (["tinytext", "text", "mediumtext", "longtext"].includes(type)) type = "text";
      else if (type === "tinyint") type = `tinyint(${String(c.columnType).match(/\((\d+)\)/)?.[1] ?? ""})`;
      target.columns.set(c.name, { type, nullable: c.isNullable === "YES", raw: String(c.dataType).toLowerCase() });
    }
    const idxRows = rows(
      await db.$queryRawUnsafe(
        `SELECT TABLE_NAME AS \`table\`, INDEX_NAME AS idx, NON_UNIQUE AS nonUnique, SEQ_IN_INDEX AS seq, COLUMN_NAME AS name
         FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`,
      ),
    );
    const grouped = new Map();
    for (const r of idxRows) {
      if (r.idx === "PRIMARY") continue;
      const key = `${r.table}|${r.idx}`;
      if (!grouped.has(key)) grouped.set(key, { table: r.table, unique: Number(r.nonUnique) === 0, cols: [] });
      grouped.get(key).cols.push(r.name);
    }
    for (const g of grouped.values()) {
      actual.get(g.table)?.indexes.add(`${g.unique ? "U" : "I"}|${g.cols.join(",")}`);
    }
    const fkRows = rows(
      await db.$queryRawUnsafe(
        `SELECT k.TABLE_NAME AS \`table\`, k.CONSTRAINT_NAME AS constraintName, k.COLUMN_NAME AS \`from\`,
                k.REFERENCED_TABLE_NAME AS refTable, k.REFERENCED_COLUMN_NAME AS refCol, k.ORDINAL_POSITION AS ord
         FROM information_schema.KEY_COLUMN_USAGE k
         JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
           ON rc.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND rc.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND rc.TABLE_NAME = k.TABLE_NAME
         WHERE k.TABLE_SCHEMA = DATABASE() AND k.REFERENCED_TABLE_NAME IS NOT NULL
         ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION`,
      ),
    );
    const fkSequences = new Map(); // table -> Set<"col1,col2"> (FK from-column sequences, in order)
    for (const fk of fkRows) {
      actual.get(fk.table)?.fks.add(`${fk.from}->${fk.refTable}.${fk.refCol}`);
      if (!fkSequences.has(fk.table)) fkSequences.set(fk.table, new Map());
      const byConstraint = fkSequences.get(fk.table);
      if (!byConstraint.has(fk.constraintName)) byConstraint.set(fk.constraintName, []);
      byConstraint.get(fk.constraintName).push(fk.from);
    }
    const expected = parsePrismaSchema(readFileSync("prisma/schema.mysql.prisma", "utf8"), "mysql");
    // MariaDB implements JSON as a LONGTEXT alias and reports it as such in
    // INFORMATION_SCHEMA. A schema Json column whose DB type is longtext is
    // therefore the same column, not drift (real TEXT columns still differ).
    for (const [table, exp] of expected) {
      const act = actual.get(table);
      if (!act) continue;
      for (const [col, ec] of exp.columns) {
        const ac = act.columns.get(col);
        if (ac && ec.type === "json" && ac.raw === "longtext") ac.type = "json";
      }
    }
    // MySQL auto-creates a plain index for every FK whose columns have no
    // suitable declared index. Those support indexes are an engine detail,
    // not schema drift (the declared @@index/@unique set is what counts),
    // so drop non-unique actual indexes that merely back an FK sequence
    // and are not declared in the schema.
    for (const [table, info] of actual) {
      const sequences = new Set([...(fkSequences.get(table)?.values() ?? [])].map((cols) => cols.join(",")));
      if (!sequences.size) continue;
      for (const sig of [...info.indexes]) {
        const cols = sig.slice(2);
        if (sig.startsWith("I|") && sequences.has(cols) && !expected.get(table)?.indexes.has(sig)) {
          info.indexes.delete(sig);
        }
      }
    }
    return { expected, drift: compareStructures(expected, actual) };
  } finally {
    await db.$disconnect().catch(() => {});
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const provider = process.argv[2] ?? "sqlite";
  try {
    const { expected, drift } = provider === "mysql" ? await runMysql() : runSqlite();
    if (drift.length) {
      console.error(`[${provider}] schema drift detected (${drift.length}):`);
      for (const line of drift) console.error(`  ${line}`);
      if (process.env.GITHUB_ACTIONS) {
        // Republish as a check-run annotation (readable via the API even
        // where runner logs are not). GitHub stores only ~10 annotations
        // per check run, so emit ONE combined annotation with the full
        // list instead of per-line annotations. Escape metachars.
        const esc = (s) => String(s).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
        const all = drift.map((l) => esc(l)).join("%0A");
        console.log(`::error title=Schema drift full list (${provider}, ${drift.length})::${all.slice(0, 60000)}`);
      }
      process.exit(1);
    }
    console.log(`[${provider}] migrations replay to the checked-in schema structure (${expected.size} tables, defaults ignored by design).`);
  } catch (error) {
    console.error(`[${provider}] drift check failed:`, error instanceof Error ? error.message : error);
    if (process.env.GITHUB_ACTIONS) {
      const esc = (s) => String(s).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
      console.log(`::error title=Schema drift check error (${provider})::${esc(error instanceof Error ? error.message : error)}`);
    }
    process.exit(1);
  }
}
