import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
function models(path: string) {
  const result = new Map<string, string[]>();
  for (const match of readFileSync(path, "utf8").matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)) {
    const fields = [...match[2].matchAll(/^\s+(\w+)\s+(String|Int|Float|Boolean|DateTime|Json|BigInt)(\?)?/gm)].map(f => f.slice(1).join(" "));
    result.set(match[1], fields);
  }
  return result;
}
describe("provider schema parity", () => {
  const sqlite = models("prisma/schema.prisma"), mysql = models("prisma/schema.mysql.prisma");
  it("keeps every model and scalar field in both providers", () => { expect([...mysql.keys()].sort()).toEqual([...sqlite.keys()].sort()); for (const [name, fields] of sqlite) expect(mysql.get(name), name).toEqual(fields); });
  it("has a separate MySQL lock and additive migration", () => {
    expect(readFileSync("prisma/migrations/mysql/migration_lock.toml", "utf8")).toContain('provider = "mysql"');
    const sql = readFileSync("prisma/migrations/mysql/20261102000000_integrated_feature_kits/migration.sql", "utf8");
    for (const name of ["KitDocument", "SeoAudit", "EmailCampaign", "EmailDelivery", "SupportConversation", "SupportMessage"]) expect(sql).toContain("CREATE TABLE `" + name + "`");
    expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|DEFAULT cuid\(|DEFAULT now\(/);
  });
  it("mirrors the canonical Agent change with additive provider migrations", () => {
    const sqliteSql = readFileSync("prisma/migrations/sqlite/20261127120000_canonical_agent_runtime/migration.sql", "utf8");
    const mysqlSql = readFileSync("prisma/migrations/mysql/20261127120000_canonical_agent_runtime/migration.sql", "utf8");
    for (const sql of [sqliteSql, mysqlSql]) {
      expect(sql).toContain("AgentIdentity");
      expect(sql).toContain("AgentExecution");
      expect(sql).toMatch(/agentIdentityId/);
      expect(sql).toMatch(/executionId/);
      expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM|UPDATE .* SET/);
    }
    expect(sqliteSql).toContain('ALTER TABLE "AiChatConversation" ADD COLUMN "agentIdentityId"');
    expect(mysqlSql).toContain('ADD COLUMN `agentIdentityId`');
  });
  it("adds owner-scoped Agent memory with matching SQLite and MySQL constraints", () => {
    const sqliteSql = readFileSync("prisma/migrations/sqlite/20261127130000_agent_memory/migration.sql", "utf8");
    const mysqlSql = readFileSync("prisma/migrations/mysql/20261127130000_agent_memory/migration.sql", "utf8");
    for (const sql of [sqliteSql, mysqlSql]) {
      expect(sql).toContain("AgentMemoryRecord");
      expect(sql).toContain("agentIdentityId");
      expect(sql).toContain("userId");
      expect(sql).toContain("ON DELETE CASCADE");
      expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM|UPDATE .* SET/);
    }
  });
  it("adds only nullable retrieved-source metadata to both message schemas", () => {
    const sqliteSql = readFileSync("prisma/migrations/sqlite/20261127140000_agent_tool_sources/migration.sql", "utf8");
    const mysqlSql = readFileSync("prisma/migrations/mysql/20261127140000_agent_tool_sources/migration.sql", "utf8");
    expect(sqliteSql).toContain('ADD COLUMN "toolSources" JSONB');
    expect(mysqlSql).toContain('ADD COLUMN `toolSources` JSON NULL');
    expect(sqliteSql + mysqlSql).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM|UPDATE .* SET/);
  });
  it("links canonical workflow drafts to identity and conversation in both providers", () => {
    const sqliteSql = readFileSync("prisma/migrations/sqlite/20261127150000_agent_workflows/migration.sql", "utf8");
    const mysqlSql = readFileSync("prisma/migrations/mysql/20261127150000_agent_workflows/migration.sql", "utf8");
    for (const sql of [sqliteSql, mysqlSql]) {
      expect(sql).toContain("agentIdentityId");
      expect(sql).toContain("conversationId");
      expect(sql).toContain("AiChatConversation");
      expect(sql).toContain("ON DELETE SET NULL");
      expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM|UPDATE .* SET/);
    }
  });
  it("adds owner-scoped Agent reference documents independently from conversation memory", () => {
    const sqliteSql = readFileSync("prisma/migrations/sqlite/20261127160000_agent_knowledge/migration.sql", "utf8");
    const mysqlSql = readFileSync("prisma/migrations/mysql/20261127160000_agent_knowledge/migration.sql", "utf8");
    for (const sql of [sqliteSql, mysqlSql]) {
      expect(sql).toContain("AgentKnowledgeDocument");
      expect(sql).toContain("sourceLabel");
      expect(sql).toContain("agentIdentityId");
      expect(sql).toContain("ON DELETE CASCADE");
      expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM|UPDATE .* SET/);
    }
    expect(sqliteSql).toContain('REFERENCES "User"("id")');
    expect(mysqlSql).toContain('REFERENCES `User` (`id`)');
  });
  it("adds lease-fenced durable workflow jobs without altering historical task rows", () => {
    const sqliteSql = readFileSync("prisma/migrations/sqlite/20261127170000_agent_workflow_queue/migration.sql", "utf8");
    const mysqlSql = readFileSync("prisma/migrations/mysql/20261127170000_agent_workflow_queue/migration.sql", "utf8");
    for (const sql of [sqliteSql, mysqlSql]) {
      expect(sql).toContain("AgentWorkflowJob");
      expect(sql).toContain("leaseToken");
      expect(sql).toContain("providerStartedAt");
      expect(sql).toContain("ON DELETE CASCADE");
      expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM|UPDATE .* SET/);
    }
    expect(sqliteSql).toContain('REFERENCES "AiTask"("id")');
    expect(mysqlSql).toContain('REFERENCES `AiTask` (`id`)');
  });
});
