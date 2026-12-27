/**
 * Autonomous Virtual Office Task Engine (Section 8)
 * =================================================
 * Keeps a task list in memory: it is lost on restart, and nothing runs the tasks yet.
 * Handles task state transitions:
 *   created -> planned -> approval_required -> queued -> running -> verification -> completed | failed | cancelled
 *
 * Records a risk level (L0-L4) and a log on each task.
 */

import { randomUUID } from "node:crypto";
import { type DepartmentId } from "./department-registry";

export type TaskRiskLevel = "L0" | "L1" | "L2" | "L3" | "L4";

export type TaskStatus =
  | "created"
  | "planned"
  | "approval_required"
  | "queued"
  | "running"
  | "verification"
  | "completed"
  | "failed"
  | "cancelled";

export interface VirtualOfficeTask {
  id: string;
  departmentId: DepartmentId;
  title: string;
  titleBn: string;
  description: string;
  assignedAgent: string;
  riskLevel: TaskRiskLevel;
  status: TaskStatus;
  progressPercent: number;
  planSteps: string[];
  executionLogs: { timestamp: string; stage: string; message: string }[];
  artifacts: { title: string; type: string; uriOrContent: string }[];
  requiresApproval: boolean;
  approvalStatus?: "pending" | "approved" | "rejected";
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

// In-memory only; not persisted.
const activeTasksStore: Map<string, VirtualOfficeTask> = new Map();

/** Retrieve all active Virtual Office tasks. */
export function listVirtualOfficeTasks(departmentId?: DepartmentId): VirtualOfficeTask[] {
  const tasks = Array.from(activeTasksStore.values());
  if (!departmentId) return tasks.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return tasks.filter((t) => t.departmentId === departmentId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Create and queue a new Virtual Office task. */
export function createVirtualOfficeTask(params: {
  departmentId: DepartmentId;
  title: string;
  titleBn: string;
  description: string;
  assignedAgent: string;
  riskLevel: TaskRiskLevel;
  planSteps: string[];
}): VirtualOfficeTask {
  const id = `task-${randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const requiresApproval = params.riskLevel === "L3" || params.riskLevel === "L4";

  const task: VirtualOfficeTask = {
    id,
    departmentId: params.departmentId,
    title: params.title,
    titleBn: params.titleBn,
    description: params.description,
    assignedAgent: params.assignedAgent,
    riskLevel: params.riskLevel,
    status: requiresApproval ? "approval_required" : "planned",
    progressPercent: 0,
    planSteps: params.planSteps,
    executionLogs: [
      {
        timestamp: now,
        stage: "created",
        message: `Task initiated via Bahar AI. Risk classification: ${params.riskLevel}.`,
      },
    ],
    artifacts: [],
    requiresApproval,
    approvalStatus: requiresApproval ? "pending" : undefined,
    createdAt: now,
    updatedAt: now,
  };

  activeTasksStore.set(id, task);
  return task;
}

/** Update task stage or complete it. */
export function updateTaskProgress(
  id: string,
  progress: number,
  status: TaskStatus,
  logMessage?: string,
  artifact?: { title: string; type: string; uriOrContent: string },
): VirtualOfficeTask | null {
  const task = activeTasksStore.get(id);
  if (!task) return null;

  task.progressPercent = Math.min(100, Math.max(0, progress));
  task.status = status;
  task.updatedAt = new Date().toISOString();

  if (logMessage) {
    task.executionLogs.push({
      timestamp: task.updatedAt,
      stage: status,
      message: logMessage,
    });
  }

  if (artifact) {
    task.artifacts.push(artifact);
  }

  if (status === "completed") {
    task.completedAt = task.updatedAt;
  }

  activeTasksStore.set(id, task);
  return task;
}
