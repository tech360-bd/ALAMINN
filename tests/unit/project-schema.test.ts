import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FIELD_LIMITS } from "@/lib/journal/fields";
import { PROJECT_LIMITS } from "@/lib/projects/fields";
import { serializeProjectGallery } from "@/lib/projects/fields";

/**
 * The project case-study columns, in both schemas and both migrations.
 *
 * These are static checks of the repository artifacts. They do not prove
 * anything about a live database; the migration rehearsal is a separate,
 * authorised step (see docs/audit/MIGRATION-20261208-project-case-study-fields.md).
 */

const ROOT = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

const NEW_COLUMNS = [
  "objectives",
  "modules",
  "challenges",
  "roadmap",
  "coverAlt",
  "coverFocus",
  "coverCaption",
  "coverRatio",
  "heroImage",
  "heroAlt",
  "heroFocus",
  "heroCaption",
  "heroRatio",
  "heroMobileImage",
  "heroMobileAlt",
  "galleryItems",
];

const SQLITE_MIGRATION = "prisma/migrations/sqlite/20261208000000_project_case_study_fields/migration.sql";
const MYSQL_MIGRATION = "prisma/migrations/mysql/20261208000000_project_case_study_fields/migration.sql";

function modelBody(schema: string, name: string): string {
  const start = schema.indexOf(`model ${name} {`);
  expect(start, `model ${name}`).toBeGreaterThan(-1);
  return schema.slice(start, schema.indexOf("\n}", start));
}

describe("project case-study columns", () => {
  it("declares the sixteen nullable columns in both schemas", () => {
    for (const file of ["prisma/schema.prisma", "prisma/schema.mysql.prisma"]) {
      const body = modelBody(read(file), "Project");
      for (const column of NEW_COLUMNS) {
        expect(body, `${file} ${column}`).toMatch(new RegExp(`^\\s+${column}\\s+String\\?`, "m"));
      }
    }
  });

  it("adds each column once, nullable and without a default, in SQLite", () => {
    const sql = read(SQLITE_MIGRATION);
    const statements = sql
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("--"));
    expect(statements).toHaveLength(16);
    for (const column of NEW_COLUMNS) {
      expect(statements, column).toContain(`ALTER TABLE "Project" ADD COLUMN "${column}" TEXT;`);
    }
    expect(sql).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\b|\bNOT\s+NULL\b|\bDEFAULT\b/i);
  });

  it("adds each column once, nullable, in MySQL", () => {
    const sql = read(MYSQL_MIGRATION);
    const statement = sql
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("--"))
      .join(" ");
    expect(statement.match(/^ALTER TABLE `Project` /)?.[0]).toBe("ALTER TABLE `Project` ");
    expect(statement.match(/ALTER TABLE/g)).toHaveLength(1);
    for (const column of NEW_COLUMNS) {
      expect(statement, column).toMatch(new RegExp(`ADD COLUMN \`${column}\` [A-Z]+\\(?\\d*\\)? NULL`));
    }
    expect(sql).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\b|\bNOT\s+NULL\b|\bDEFAULT\b/i);
  });

  it("keeps the MySQL gallery column large enough for a full gallery", () => {
    // A TEXT column holds 65,535 bytes. A gallery of 24 pictures whose
    // descriptions use a three-byte script is larger than that.
    const worst = serializeProjectGallery(
      Array.from({ length: PROJECT_LIMITS.galleryItems }, () => ({
        url: "h".repeat(FIELD_LIMITS.url),
        alt: "অ".repeat(FIELD_LIMITS.alt),
        focus: "50% 50%",
        caption: "অ".repeat(FIELD_LIMITS.caption),
        credit: "অ".repeat(PROJECT_LIMITS.credit),
        mobileUrl: "h".repeat(FIELD_LIMITS.url),
        placement: "architecture" as const,
      })),
    );
    expect(Buffer.byteLength(worst, "utf8")).toBeGreaterThan(65_535);
    expect(Buffer.byteLength(worst, "utf8")).toBeLessThan(16_777_215);

    expect(modelBody(read("prisma/schema.mysql.prisma"), "Project")).toMatch(
      /^\s+galleryItems\s+String\?\s+@db\.MediumText/m,
    );
    expect(read(MYSQL_MIGRATION)).toContain("ADD COLUMN `galleryItems` MEDIUMTEXT NULL");
  });

  it("leaves the MySQL Project row inside the 65,535-byte row limit", () => {
    // InnoDB counts each VARCHAR at its declared length in bytes
    // (utf8mb4: four bytes a character) and each TEXT/BLOB column as a
    // pointer. The limit is checked at ALTER TABLE time.
    const body = modelBody(read("prisma/schema.mysql.prisma"), "Project");
    let bytes = 0;
    let counted = 0;
    for (const line of body.split("\n")) {
      const varchar = /@db\.VarChar\((\d+)\)/.exec(line);
      if (varchar) {
        bytes += Number(varchar[1]) * 4;
        counted++;
        continue;
      }
      if (/@db\.(Long|Medium)?Text/.test(line)) {
        bytes += 24; // length prefix + pointer
        counted++;
        continue;
      }
      if (/\sBoolean\s/.test(line)) bytes += 1;
      if (/\sDateTime/.test(line)) bytes += 8;
    }
    expect(counted, "string columns counted").toBeGreaterThan(30);
    expect(bytes, "declared row bytes").toBeLessThan(65_535);
  });
});
