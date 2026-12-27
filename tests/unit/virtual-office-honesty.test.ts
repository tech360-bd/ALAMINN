import { describe, expect, it } from "vitest";
import { processBaharExecutiveCommand } from "@/lib/virtual-office/bahar-core";
import { DEPARTMENTS } from "@/lib/virtual-office/department-registry";
import { listVirtualOfficeTasks } from "@/lib/virtual-office/task-engine";

describe("virtual office reports nothing it did not measure", () => {
  it("starts with no tasks and no department metrics", () => {
    expect(listVirtualOfficeTasks()).toEqual([]);
    for (const d of DEPARTMENTS) {
      expect(d.health).toBe("not checked");
      expect(d.kpis).toEqual([]);
    }
  });

  it("says health was not checked in the briefing", async () => {
    const res = await processBaharExecutiveCommand("daily briefing");
    expect(res.reply).toContain("were not checked");
    expect(res.reply).not.toMatch(/healthy|optimal/i);
  });
});
