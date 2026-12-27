import { describe, expect, it, vi } from "vitest";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { aiTask: { create } } }));

import { saveRepoCheck } from "@/lib/virtual-office/task-store";

const health = (status: "clean" | "error", sha: string) => ({
  repo: "tech360-bd/ALAMINN", status, branch: "main", lastCommitSha: sha, lastCommitMsg: "m",
  uncommittedChanges: false, openIssues: 0, openPrs: 0, securityAlerts: [], findings: [],
});

describe("saved repository checks", () => {
  it("records success with the commit, and failure when GitHub was not reached", async () => {
    create.mockImplementation(async ({ data }) => ({ id: "t1", createdAt: new Date(), ...data }));
    const ok = await saveRepoCheck("u1", "check repo", [], health("clean", "abc1234"));
    expect(ok.status).toBe("completed");
    expect(ok.artifacts[0].uriOrContent).toContain("abc1234");
    const failed = await saveRepoCheck("u1", "check repo", [], health("error", "unknown"));
    expect(failed.status).toBe("failed");
    expect(failed.artifacts).toEqual([]);
  });
});
