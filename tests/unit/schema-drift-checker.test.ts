import { describe, expect, it } from "vitest";
// The checker is a plain .mjs script with pure parse/compare exports; the
// database-touching entry point only runs when invoked as the main module.
import { compareStructures, parsePrismaSchema } from "../../scripts/check-schema-drift.mjs";

const SQLITE_SCHEMA = `
model User {
  id    String     @id @default(cuid())
  email String     @unique
  name  String     @default("")
  posts Post[]
  @@index([email])
}

model Post {
  id       String   @id @default(cuid())
  authorId String
  author   User     @relation(fields: [authorId], references: [id], onDelete: Cascade)
  views    Int      @default(0)
  legacy   Boolean?
  @@map("posts")
}
`;

const MYSQL_SCHEMA = `
model User {
  id    String @id @default(cuid()) @db.VarChar(30)
  email String @unique @db.VarChar(255)
  bio   String @db.LongText
  note  String? @db.Text
}
`;

describe("parsePrismaSchema (sqlite)", () => {
  const parsed = parsePrismaSchema(SQLITE_SCHEMA, "sqlite");

  it("maps models to tables via @@map and fields via @map", () => {
    expect([...parsed.keys()].sort()).toEqual(["User", "posts"]);
    expect(parsed.get("User")?.columns.get("name")).toEqual({ type: "TEXT", nullable: false });
  });

  it("infers types, nullability and primary keys", () => {
    const posts = parsed.get("posts");
    expect(posts?.columns.get("views")).toEqual({ type: "INTEGER", nullable: false });
    expect(posts?.columns.get("legacy")).toEqual({ type: "BOOLEAN", nullable: true });
    expect(posts?.columns.get("id")?.nullable).toBe(false);
  });

  it("collects unique/index/FK signatures from schema annotations", () => {
    expect(parsed.get("User")?.indexes).toContain("U|email");
    expect(parsed.get("User")?.indexes).toContain("I|email");
    expect(parsed.get("posts")?.fks).toContain("authorId->User.id");
  });
});

describe("parsePrismaSchema (mysql)", () => {
  it("maps @db annotations to width-less MySQL type families", () => {
    const parsed = parsePrismaSchema(MYSQL_SCHEMA, "mysql");
    // Widths are deliberately not tracked (bulk @db annotations vs migrated
    // DDL); only the storage class matters.
    expect(parsed.get("User")?.columns.get("id")?.type).toBe("varchar");
    expect(parsed.get("User")?.columns.get("email")?.type).toBe("varchar");
    expect(parsed.get("User")?.columns.get("bio")?.type).toBe("text");
    expect(parsed.get("User")?.columns.get("note")).toEqual({ type: "text", nullable: true });
  });
});

describe("compareStructures", () => {
  const expected = parsePrismaSchema(SQLITE_SCHEMA, "sqlite");

  function cloneActual() {
    const actual = new Map();
    for (const [table, info] of expected) {
      actual.set(table, {
        columns: new Map([...info.columns].map(([k, v]) => [k, { ...v }])),
        indexes: new Set(info.indexes),
        fks: new Set(info.fks),
      });
    }
    return actual;
  }

  it("passes when the database matches the schema", () => {
    expect(compareStructures(expected, cloneActual())).toEqual([]);
  });

  it("flags missing/extra tables, columns, type and nullability drift", () => {
    const actual = cloneActual();
    actual.delete("posts");
    actual.get("User")?.columns.delete("name");
    actual.get("User")?.columns.set("extra", { type: "TEXT", nullable: false });
    actual.get("User")?.columns.set("email", { type: "INTEGER", nullable: true });
    const drift = compareStructures(expected, actual);
    expect(drift).toContain("missing table in database: posts");
    expect(drift).toContain("User.name: missing column in database");
    expect(drift).toContain("User.extra: unexpected column in database");
    expect(drift).toContain("User.email: type mismatch schema=TEXT database=INTEGER");
    expect(drift).toContain("User.email: nullability mismatch schema=not null database=nullable");
  });

  it("flags index and foreign-key drift", () => {
    const actual = cloneActual();
    actual.get("User")?.indexes.delete("U|email");
    actual.get("posts")?.fks.clear();
    const drift = compareStructures(expected, actual);
    expect(drift).toContain("User: missing index U|email");
    expect(drift).toContain("posts: missing foreign key authorId->User.id");
  });

  it("ignores the _prisma_migrations bookkeeping table", () => {
    const actual = cloneActual();
    actual.set("_prisma_migrations", { columns: new Map(), indexes: new Set(), fks: new Set() });
    expect(compareStructures(expected, actual)).toEqual([]);
  });
});
