import { test, describe } from "node:test";
import assert from "node:assert/strict";

describe("Virtual Office & Bahar/Alamin AI Core Integration Tests", () => {
  test("Department registry contains 9 unified departments", async () => {
    const { DEPARTMENTS } = await import("../../src/lib/virtual-office/department-registry.ts");
    assert.equal(DEPARTMENTS.length, 9, "Should have exactly 9 department workspaces");
    const deptIds = DEPARTMENTS.map((d) => d.id);
    assert.ok(deptIds.includes("executive"));
    assert.ok(deptIds.includes("engineering"));
    assert.ok(deptIds.includes("ai_rd"));
    assert.ok(deptIds.includes("marketing"));
    assert.ok(deptIds.includes("communication"));
    assert.ok(deptIds.includes("education"));
    assert.ok(deptIds.includes("media"));
    assert.ok(deptIds.includes("infrastructure"));
    assert.ok(deptIds.includes("security"));
  });

  test("Task engine supports durable task creation and lifecycle transitions", async () => {
    const {
      createVirtualOfficeTask,
      listVirtualOfficeTasks,
      updateTaskProgress,
    } = await import("../../src/lib/virtual-office/task-engine.ts");

    const task = createVirtualOfficeTask({
      departmentId: "engineering",
      title: "Test Task Verification",
      titleBn: "টেস্ট টাস্ক ভেরিফিকেশন",
      description: "Running isolated test suite",
      assignedAgent: "coding_agent",
      riskLevel: "L1",
      planSteps: ["Step 1: Check", "Step 2: Run", "Step 3: Complete"],
    });

    assert.ok(task.id.startsWith("task-"));
    assert.equal(task.status, "running");

    const updated = updateTaskProgress(task.id, 100, "completed", "Test verified successfully");
    assert.equal(updated.status, "completed");
    assert.equal(updated.progressPercent, 100);

    const all = listVirtualOfficeTasks("engineering");
    const found = all.find((t) => t.id === task.id);
    assert.ok(found);
    assert.equal(found.status, "completed");
  });

  test("Bahar AI executive command engine processes Bangla voice query", async () => {
    const { processBaharExecutiveCommand } = await import("../../src/lib/virtual-office/bahar-core.ts");

    const res = await processBaharExecutiveCommand("আমাদের ALAMINN-এর সব GitHub repository পরীক্ষা করো");
    assert.equal(res.departmentId, "engineering");
    assert.equal(res.actionTaken, "github_audit_executed");
    assert.ok(res.replyBn.includes("GitHub repository"));
    assert.ok(res.taskCreated);
    assert.equal(res.requiresApproval, false);
  });
});

  test("GitHub service safely inventories tech360-bd repositories", async () => {
    const { listOrgRepositories, auditRepositoryHealth } = await import("../../src/lib/virtual-office/github-service.ts");
    const repos = await listOrgRepositories("tech360-bd");
    assert.ok(Array.isArray(repos));
    assert.ok(repos.length > 0);
    assert.ok(repos.some((r) => r.name === "ALAMINN"));

    const health = await auditRepositoryHealth("tech360-bd/ALAMINN");
    assert.equal(health.repo, "tech360-bd/ALAMINN");
    assert.equal(health.branch, "main");
    assert.ok(health.lastCommitSha.length >= 7);
    assert.ok(Array.isArray(health.findings));
  });
