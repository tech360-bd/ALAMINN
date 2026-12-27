import { db } from "@/lib/db";
import type { GitHubRepoSummary, RepoHealthAudit } from "./github-service";
import type { VirtualOfficeTask } from "./task-engine";

const WORKFLOW = "virtual-office-repo-check";

type Evidence = { repositories: string[]; commit: string; message: string; findings: string[] };

type Row = { id: string; objective: string; status: string; result: string | null; createdAt: Date; completedAt: Date | null };

function toTask(row: Row): VirtualOfficeTask {
  let evidence: Evidence = { repositories: [], commit: "unknown", message: "", findings: [] };
  try {
    evidence = { ...evidence, ...JSON.parse(row.result ?? "{}") };
  } catch {
    // An edited, non-JSON result is shown as having no evidence.
  }
  const done = row.status !== "failed";
  const at = (row.completedAt ?? row.createdAt).toISOString();
  return {
    id: row.id,
    departmentId: "engineering",
    title: row.objective,
    titleBn: "গিটহাব রিপোজিটরি পরীক্ষা",
    description: "Read-only repository check. No security scan.",
    assignedAgent: "github-read",
    riskLevel: "L0",
    status: done ? "completed" : "failed",
    progressPercent: done ? 100 : 0,
    planSteps: ["List repositories", "Read the latest commit on main"],
    executionLogs: [
      { timestamp: at, stage: "repositories", message: evidence.repositories.join(", ") || "None returned" },
      { timestamp: at, stage: "commit", message: `${evidence.commit} ${evidence.message}`.trim() },
      ...evidence.findings.map((message) => ({ timestamp: at, stage: "finding", message })),
    ],
    artifacts: done
      ? [{ title: "Commit", type: "link", uriOrContent: `https://github.com/tech360-bd/ALAMINN/commit/${evidence.commit}` }]
      : [],
    requiresApproval: false,
    createdAt: row.createdAt.toISOString(),
    updatedAt: at,
    completedAt: done ? at : undefined,
  };
}

/** Save what a repository check actually returned. It fails if GitHub was not reached. */
export async function saveRepoCheck(
  requesterId: string,
  prompt: string,
  repos: GitHubRepoSummary[],
  health: RepoHealthAudit,
): Promise<VirtualOfficeTask> {
  const evidence: Evidence = {
    repositories: repos.map((r) => r.fullName),
    commit: health.lastCommitSha,
    message: health.lastCommitMsg,
    findings: health.findings,
  };
  const row = await db.aiTask.create({
    data: {
      requesterId,
      workflow: WORKFLOW,
      objective: "GitHub repository check",
      prompt,
      approvalRequired: false,
      status: health.status === "error" ? "failed" : "delivered",
      result: JSON.stringify(evidence),
      completedAt: new Date(),
    },
  });
  return toTask(row);
}

export async function listSavedRepoChecks(limit = 20): Promise<VirtualOfficeTask[]> {
  const rows = await db.aiTask.findMany({ where: { workflow: WORKFLOW }, orderBy: { createdAt: "desc" }, take: limit });
  return rows.map(toTask);
}
