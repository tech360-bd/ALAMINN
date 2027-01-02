import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], { encoding: "utf8" }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});

vi.mock("@/lib/ai/free-tools", () => ({
  toolAcademicResearchLookup: vi.fn(),
  toolWebInstantSearch: vi.fn(),
  toolWikipediaLookup: vi.fn(),
}));

import { db } from "@/lib/db";
import { toolWebInstantSearch } from "@/lib/ai/free-tools";
import { executeCanonicalAgentTool } from "@/lib/agent/tools";
import {
  EMERGENCY_STOP_SETTING_KEY,
  isEmergencyStopActive,
  setEmergencyStopState,
} from "@/lib/personal-intelligence/crypto-envelope";

const context = {
  userId: "control-plane-fixture-owner",
  role: "OWNER",
  capability: "jara" as const,
};

describe("agent control-plane disposable persistence", () => {
  beforeEach(() => {
    vi.mocked(toolWebInstantSearch).mockReset();
  });

  afterAll(async () => {
    await db.auditLog.deleteMany({ where: { action: "agent.control_plane" } });
    await db.setting.deleteMany({ where: { key: EMERGENCY_STOP_SETTING_KEY } });
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  it("persists redacted audit events and fail-closed emergency-stop state in disposable SQLite", async () => {
    vi.mocked(toolWebInstantSearch).mockResolvedValue({ provider: "fixture", results: [] });
    expect((await isEmergencyStopActive()).halted).toBe(false);

    const allowed = await executeCanonicalAgentTool("web_instant_search", {
      query: "programs",
      secret: "must-not-be-audited",
    }, context);
    expect(allowed.trace.ok).toBe(true);

    const allowedRows = await db.auditLog.findMany({
      where: { action: "agent.control_plane", resourceId: "web_instant_search" },
    });
    expect(allowedRows).toHaveLength(2);
    const allowedMetadata = allowedRows.map((row) => JSON.parse(row.meta ?? "{}") as Record<string, unknown>);
    expect(allowedMetadata.map((meta) => meta.outcome).sort()).toEqual(["started", "succeeded"]);
    expect(allowedMetadata.every((meta) => !("args" in meta) && !("secret" in meta) && !("query" in meta))).toBe(true);
    expect(JSON.stringify(allowedRows)).not.toContain("must-not-be-audited");

    await setEmergencyStopState({ halted: true, reason: "disposable fixture stop", actorId: "fixture-operator" });
    expect((await isEmergencyStopActive()).halted).toBe(true);
    const stopped = await executeCanonicalAgentTool("web_instant_search", { query: "programs" }, context);
    expect(stopped.output).toMatchObject({ code: "EMERGENCY_STOP_ACTIVE" });
    expect(toolWebInstantSearch).toHaveBeenCalledTimes(1);

    const stoppedRows = await db.auditLog.findMany({
      where: { action: "agent.control_plane", resourceId: "web_instant_search" },
    });
    const stoppedMetadata = stoppedRows.map((row) => JSON.parse(row.meta ?? "{}") as Record<string, unknown>);
    expect(stoppedMetadata).toContainEqual(expect.objectContaining({ outcome: "denied", code: "EMERGENCY_STOP_ACTIVE" }));

    await db.setting.update({
      where: { key: EMERGENCY_STOP_SETTING_KEY },
      data: { value: "{malformed-fixture-json" },
    });
    expect((await isEmergencyStopActive()).halted).toBe(true);
  });
});
