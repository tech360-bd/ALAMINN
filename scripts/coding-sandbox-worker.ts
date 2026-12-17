/**
 * Isolated Coding Sandbox Worker (out-of-process execution boundary)
 * ------------------------------------------------------------------
 * Houses the detached git worktree diff generator OUTSIDE `src/` so no Next.js
 * request handler imports `node:child_process`.
 *
 * Security model:
 *   - Diff-only proposals (no `vitestTarget`) run strictly hardcoded `git`
 *     commands with hooks, fsmonitor, ssh, and external diff drivers disabled,
 *     and `--` path separators to prevent option injection.
 *   - Executing `vitestTarget` runs untrusted proposed JS/TS code. It is
 *     **NEVER** executed directly on the host OS. It is disabled by default
 *     (`SANDBOX_EXECUTION_DISABLED`) unless BOTH:
 *       1. `CODING_SANDBOX_ENABLE_EXECUTION=true`, AND
 *       2. `CODING_SANDBOX_CONTAINER_IMAGE` is set AND an OCI runtime
 *          (`docker` or `podman`) is available and responds to `version`.
 *     When enabled, the container runs with `--rm --network=none --read-only
 *     --cap-drop=ALL --security-opt=no-new-privileges --user=65534:65534
 *     --pids-limit=128 --memory=512m --cpus=1` and read-only bind mounts.
 *
 * Usage:
 *   - Library import (tests / CLI scripts): `executeIsolatedWorktreeProposal(...)`
 *   - Optional loopback worker service:
 *       CODING_SANDBOX_WORKER_PORT=3008 INTERNAL_SERVICE_SECRET=... npx tsx scripts/coding-sandbox-worker.ts
 */

import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import {
  assertAuthorizedEditPath,
  assertAuthorizedRepoPath,
  buildSandboxEnv,
  VITEST_TARGET_RE,
  type IsolatedWorkspaceRunResult,
} from "../src/lib/personal-intelligence/coding-sandbox";
import {
  Bun_,
  internalJsonResponse,
  isBrowserOriginatedRequest,
  verifyInternalServiceRequest,
} from "../mini-services/_shared/bun-shim";

const execFileAsync = promisify(execFile);
const SERVICE_NAME = "coding-sandbox-worker";
const MAX_WORKER_BODY_BYTES = 512 * 1024;
const CONTAINER_IMAGE_RE = /^[a-z0-9][a-z0-9._/:@-]{2,200}$/i;

const HARDENED_GIT_FLAGS = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "core.sshCommand=false",
  "-c",
  "core.attributesfile=/dev/null",
  "-c",
  "core.autocrlf=false",
  "-c",
  "core.quotePath=false",
] as const;

export interface ContainerSandboxConfig {
  runtime: "docker" | "podman";
  image: string;
}

/**
 * Checks whether true OCI container isolation is explicitly enabled and ready.
 * Never returns a host-execution fallback.
 */
export function resolveContainerSandboxConfig(): ContainerSandboxConfig | null {
  if (process.env.CODING_SANDBOX_ENABLE_EXECUTION !== "true") return null;
  const image = (process.env.CODING_SANDBOX_CONTAINER_IMAGE || "").trim();
  if (!image || !CONTAINER_IMAGE_RE.test(image) || image.startsWith("-")) return null;
  const requestedRuntime = (process.env.CODING_SANDBOX_CONTAINER_RUNTIME || "docker").trim().toLowerCase();
  if (requestedRuntime !== "docker" && requestedRuntime !== "podman") return null;
  try {
    execFileSync(requestedRuntime, ["version", "--format", "{{.Client.Version}}"], {
      stdio: "pipe",
      timeout: 3_000,
    });
    return { runtime: requestedRuntime, image };
  } catch {
    return null;
  }
}

export function buildContainerRunArgs(
  cfg: ContainerSandboxConfig,
  repoRoot: string,
  workspaceDir: string,
  vitestTarget: string,
): string[] {
  return [
    "run",
    "--rm",
    "--network=none",
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--user=65534:65534",
    "--pids-limit=128",
    "--memory=512m",
    "--cpus=1",
    "--tmpfs=/tmp:rw,noexec,nosuid,size=128m",
    "--env=CI=1",
    "--env=NODE_ENV=test",
    "--env=HOME=/tmp",
    "--env=NO_COLOR=1",
    `--mount=type=bind,source=${workspaceDir},target=/workspace,readonly`,
    `--mount=type=bind,source=${join(repoRoot, "node_modules")},target=/workspace/node_modules,readonly`,
    "-w",
    "/workspace",
    cfg.image,
    "node",
    "/workspace/node_modules/vitest/vitest.mjs",
    "run",
    "--",
    vitestTarget,
  ];
}

function validateProposalInput(input: {
  edits: Array<{ path: string; newContent: string }>;
  vitestTarget?: string;
  repoRoot: string;
}): ContainerSandboxConfig | null {
  if (!Array.isArray(input.edits) || !input.edits.length || input.edits.length > 6) {
    throw new Error("Isolated workspace proposal requires 1–6 allowlisted file edits.");
  }

  for (const edit of input.edits) {
    if (!edit || typeof edit.path !== "string" || typeof edit.newContent !== "string") {
      throw new Error("Each edit must include string `path` and `newContent`.");
    }
    assertAuthorizedEditPath(edit.path, input.repoRoot);
    if (edit.newContent.length > 100_000) {
      throw new Error(`Proposed content for ${edit.path} exceeds 100 KB limit.`);
    }
  }

  if (input.vitestTarget !== undefined) {
    if (typeof input.vitestTarget !== "string") {
      throw new Error("`vitestTarget` must be a string path under `tests/`.");
    }
    assertAuthorizedRepoPath(input.vitestTarget, input.repoRoot);
    if (!VITEST_TARGET_RE.test(input.vitestTarget)) {
      throw new Error("`vitestTarget` must be a safe test/spec file path under `tests/`.");
    }
    const containerCfg = resolveContainerSandboxConfig();
    if (!containerCfg) {
      throw Object.assign(
        new Error(
          "Privileged test execution is disabled because true container isolation is not available. Configure CODING_SANDBOX_ENABLE_EXECUTION=true, CODING_SANDBOX_CONTAINER_IMAGE, and an available docker/podman runtime, or submit a diff-only proposal without vitestTarget.",
        ),
        { code: "SANDBOX_EXECUTION_DISABLED" },
      );
    }
    return containerCfg;
  }

  return null;
}

function cleanupWorktree(repoRoot: string, workspaceDir: string): boolean {
  let removed = false;
  try {
    execFileSync("git", [...HARDENED_GIT_FLAGS, "worktree", "remove", "--force", workspaceDir], {
      cwd: repoRoot,
      stdio: "pipe",
      timeout: 10_000,
    });
    removed = true;
  } catch {
    removed = false;
  }
  try {
    rmSync(workspaceDir, { recursive: true, force: true });
  } catch {
    // checked via existsSync below
  }
  return removed && !existsSync(workspaceDir);
}

/**
 * Synchronous helper for CLI/tests. Generates a clean detached-worktree diff
 * (no untrusted code runs). When `vitestTarget` is supplied, requires true
 * container isolation and refuses host execution (`SANDBOX_EXECUTION_DISABLED`).
 */
export function executeIsolatedWorktreeProposal(input: {
  edits: Array<{ path: string; newContent: string }>;
  vitestTarget?: string;
  repoRoot?: string;
}): IsolatedWorkspaceRunResult {
  const repoRoot = input.repoRoot ?? process.cwd();
  const containerCfg = validateProposalInput({ ...input, repoRoot });

  const workspaceDir = mkdtempSync(join(tmpdir(), "alaminn-coding-wt-"));
  const workspaceId = `wt-${Date.now().toString(36)}`;
  const modifiedFiles: string[] = [];
  let diffPatch = "";
  let testPassed = true;
  let testOutput = "No test target requested; static path & diff checks succeeded.";
  let cleanupOutcome = false;

  try {
    execFileSync("git", [...HARDENED_GIT_FLAGS, "worktree", "add", "--detach", workspaceDir, "HEAD"], {
      cwd: repoRoot,
      stdio: "pipe",
      timeout: 15_000,
    });

    for (const edit of input.edits) {
      const targetFull = assertAuthorizedEditPath(edit.path, workspaceDir);
      mkdirSync(dirname(targetFull), { recursive: true });
      writeFileSync(targetFull, edit.newContent, "utf8");
      execFileSync("git", [...HARDENED_GIT_FLAGS, "add", "-N", "--", edit.path], {
        cwd: workspaceDir,
        stdio: "pipe",
        timeout: 5_000,
      });
      modifiedFiles.push(edit.path);
    }

    diffPatch = execFileSync("git", [...HARDENED_GIT_FLAGS, "diff", "--no-ext-diff", "--", ...modifiedFiles], {
      cwd: workspaceDir,
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 1024 * 1024,
    });

    if (input.vitestTarget && containerCfg) {
      const args = buildContainerRunArgs(containerCfg, repoRoot, workspaceDir, input.vitestTarget);
      try {
        const out = execFileSync(containerCfg.runtime, args, {
          cwd: repoRoot,
          encoding: "utf8",
          timeout: 30_000,
          maxBuffer: 1024 * 1024,
          env: buildSandboxEnv(workspaceDir),
        });
        testPassed = true;
        testOutput = out.slice(-2_000);
      } catch (err) {
        testPassed = false;
        const stdout = (err as { stdout?: string })?.stdout ?? "";
        const stderr = (err as { stderr?: string })?.stderr ?? "";
        testOutput = `${stdout}\n${stderr}`.trim().slice(-2_000) || "Containerized Vitest run failed.";
      }
    }
  } finally {
    const cleaned = cleanupWorktree(repoRoot, workspaceDir);
    if (!cleaned) {
      testOutput = `${testOutput}\n[warning] isolated worktree cleanup did not fully complete`.trim().slice(-2_000);
    }
    cleanupOutcome = cleaned;
  }

  return {
    workspaceId,
    isolatedDir: workspaceDir,
    modifiedFiles,
    diffPatch: diffPatch.slice(0, 24_000),
    testPassed,
    testOutput,
    rollbackInstruction: `Changes ran exclusively inside detached worktree ${workspaceId}; main working tree untouched. To revert after applying: git checkout -- ${modifiedFiles.join(" ")}`,
    cleanedUp: cleanupOutcome,
  };
}

/** Non-blocking variant used by the HTTP worker server so the event loop stays responsive. */
export async function executeIsolatedWorktreeProposalAsync(input: {
  edits: Array<{ path: string; newContent: string }>;
  vitestTarget?: string;
  repoRoot?: string;
}): Promise<IsolatedWorkspaceRunResult> {
  const repoRoot = input.repoRoot ?? process.cwd();
  const containerCfg = validateProposalInput({ ...input, repoRoot });

  const workspaceDir = mkdtempSync(join(tmpdir(), "alaminn-coding-wt-"));
  const workspaceId = `wt-${Date.now().toString(36)}`;
  const modifiedFiles: string[] = [];
  let diffPatch = "";
  let testPassed = true;
  let testOutput = "No test target requested; static path & diff checks succeeded.";
  let cleanupOutcome = false;

  try {
    await execFileAsync("git", [...HARDENED_GIT_FLAGS, "worktree", "add", "--detach", workspaceDir, "HEAD"], {
      cwd: repoRoot,
      timeout: 15_000,
    });

    for (const edit of input.edits) {
      const targetFull = assertAuthorizedEditPath(edit.path, workspaceDir);
      mkdirSync(dirname(targetFull), { recursive: true });
      writeFileSync(targetFull, edit.newContent, "utf8");
      await execFileAsync("git", [...HARDENED_GIT_FLAGS, "add", "-N", "--", edit.path], {
        cwd: workspaceDir,
        timeout: 5_000,
      });
      modifiedFiles.push(edit.path);
    }

    const diffRes = await execFileAsync("git", [...HARDENED_GIT_FLAGS, "diff", "--no-ext-diff", "--", ...modifiedFiles], {
      cwd: workspaceDir,
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 1024 * 1024,
    });
    diffPatch = diffRes.stdout;

    if (input.vitestTarget && containerCfg) {
      const args = buildContainerRunArgs(containerCfg, repoRoot, workspaceDir, input.vitestTarget);
      try {
        const res = await execFileAsync(containerCfg.runtime, args, {
          cwd: repoRoot,
          encoding: "utf8",
          timeout: 30_000,
          maxBuffer: 1024 * 1024,
          env: buildSandboxEnv(workspaceDir),
        });
        testPassed = true;
        testOutput = res.stdout.slice(-2_000);
      } catch (err) {
        testPassed = false;
        const stdout = (err as { stdout?: string })?.stdout ?? "";
        const stderr = (err as { stderr?: string })?.stderr ?? "";
        testOutput = `${stdout}\n${stderr}`.trim().slice(-2_000) || "Containerized Vitest run failed.";
      }
    }
  } finally {
    const cleaned = cleanupWorktree(repoRoot, workspaceDir);
    if (!cleaned) {
      testOutput = `${testOutput}\n[warning] isolated worktree cleanup did not fully complete`.trim().slice(-2_000);
    }
    cleanupOutcome = cleaned;
  }

  return {
    workspaceId,
    isolatedDir: workspaceDir,
    modifiedFiles,
    diffPatch: diffPatch.slice(0, 24_000),
    testPassed,
    testOutput,
    rollbackInstruction: `Changes ran exclusively inside detached worktree ${workspaceId}; main working tree untouched. To revert after applying: git checkout -- ${modifiedFiles.join(" ")}`,
    cleanedUp: cleanupOutcome,
  };
}

async function readBoundedWorkerJson(req: Request): Promise<unknown> {
  const cl = req.headers.get("content-length");
  if (cl && Number.parseInt(cl, 10) > MAX_WORKER_BODY_BYTES) {
    throw Object.assign(new Error("Payload too large."), { status: 413 });
  }
  const reader = req.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_WORKER_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw Object.assign(new Error("Payload too large."), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  return JSON.parse(merged.toString("utf8"));
}

export async function handleSandboxWorkerRequest(req: Request): Promise<Response> {
  if (isBrowserOriginatedRequest(req)) {
    return internalJsonResponse(SERVICE_NAME, { success: false, error: "Browser requests forbidden" }, 403);
  }
  const url = new URL(req.url);
  if (url.pathname === "/health" && req.method === "GET") {
    const containerCfg = resolveContainerSandboxConfig();
    return internalJsonResponse(SERVICE_NAME, {
      status: "healthy",
      service: SERVICE_NAME,
      containerExecutionEnabled: Boolean(containerCfg),
    });
  }
  const auth = verifyInternalServiceRequest(req);
  if (!auth.ok) {
    return internalJsonResponse(SERVICE_NAME, { success: false, error: auth.error }, auth.status);
  }
  if (url.pathname === "/worktree-proposal" && req.method === "POST") {
    try {
      const payload = (await readBoundedWorkerJson(req)) as {
        edits?: Array<{ path: string; newContent: string }>;
        vitestTarget?: string;
      } | null;
      if (!payload || !Array.isArray(payload.edits)) {
        return internalJsonResponse(SERVICE_NAME, { success: false, error: "edits array required" }, 400);
      }
      const result = await executeIsolatedWorktreeProposalAsync({
        edits: payload.edits,
        vitestTarget: payload.vitestTarget,
      });
      return internalJsonResponse(SERVICE_NAME, { success: true, data: result });
    } catch (err) {
      const status =
        (err as { status?: number })?.status === 413
          ? 413
          : (err as { code?: string })?.code === "SANDBOX_EXECUTION_DISABLED"
            ? 503
            : 400;
      const message = err instanceof Error ? err.message : "Worktree proposal failed";
      return internalJsonResponse(SERVICE_NAME, { success: false, error: message }, status);
    }
  }
  return internalJsonResponse(SERVICE_NAME, { success: false, error: "Not found" }, 404);
}

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("coding-sandbox-worker.ts");

if (isMain && process.env.MINI_SERVICE_NO_LISTEN !== "1") {
  const port = Number.parseInt(process.env.CODING_SANDBOX_WORKER_PORT || "3008", 10) || 3008;
  const server = await Bun_.serve({ port, fetch: handleSandboxWorkerRequest });
  console.log(`[${SERVICE_NAME}] listening on ${server.hostname}:${server.port}`);
  const stop = () => {
    server.stop(true);
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
