/**
 * Isolated Coding Sandbox Worker (out-of-process execution boundary)
 * ------------------------------------------------------------------
 * Houses the `execFileSync`-based detached git worktree runner OUTSIDE `src/`
 * so no Next.js request handler imports `node:child_process`.
 *
 * Usage:
 *   - Library import (tests / CLI scripts): `executeIsolatedWorktreeProposal(...)`
 *   - Optional loopback worker service:
 *       CODING_SANDBOX_WORKER_PORT=3008 INTERNAL_SERVICE_SECRET=... npx tsx scripts/coding-sandbox-worker.ts
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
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

const SERVICE_NAME = "coding-sandbox-worker";

function cleanupWorktree(repoRoot: string, workspaceDir: string): boolean {
  let removed = false;
  try {
    execFileSync("git", ["worktree", "remove", "--force", workspaceDir], {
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
 * Creates a real isolated git worktree (`git worktree add --detach`), applies
 * allowlisted file edits inside the isolated worktree ONLY, optionally runs an
 * allowlisted Vitest test file with a stripped environment, captures `git diff`,
 * and detaches/cleans the temporary worktree so the live checkout remains
 * untouched until owner approval.
 */
export function executeIsolatedWorktreeProposal(input: {
  edits: Array<{ path: string; newContent: string }>;
  vitestTarget?: string;
  repoRoot?: string;
}): IsolatedWorkspaceRunResult {
  const repoRoot = input.repoRoot ?? process.cwd();
  if (!input.edits.length || input.edits.length > 6) {
    throw new Error("Isolated workspace proposal requires 1–6 allowlisted file edits.");
  }

  for (const edit of input.edits) {
    assertAuthorizedRepoPath(edit.path, repoRoot);
    if (edit.newContent.length > 100_000) {
      throw new Error(`Proposed content for ${edit.path} exceeds 100 KB limit.`);
    }
  }
  if (input.vitestTarget) {
    assertAuthorizedRepoPath(input.vitestTarget, repoRoot);
    if (!VITEST_TARGET_RE.test(input.vitestTarget)) {
      throw new Error("`vitestTarget` must be a safe test/spec file path under `tests/`.");
    }
  }

  const workspaceDir = mkdtempSync(join(tmpdir(), "alaminn-coding-wt-"));
  const workspaceId = `wt-${Date.now().toString(36)}`;
  let modifiedFiles: string[] = [];
  let diffPatch = "";
  let testPassed = true;
  let testOutput = "No test target requested; static path & diff checks succeeded.";
  let cleanupOutcome = false;

  try {
    execFileSync("git", ["worktree", "add", "--detach", workspaceDir, "HEAD"], {
      cwd: repoRoot,
      stdio: "pipe",
      timeout: 15_000,
    });

    modifiedFiles = [];
    for (const edit of input.edits) {
      const targetFull = assertAuthorizedRepoPath(edit.path, workspaceDir);
      mkdirSync(dirname(targetFull), { recursive: true });
      writeFileSync(targetFull, edit.newContent, "utf8");
      execFileSync("git", ["add", "-N", edit.path], {
        cwd: workspaceDir,
        stdio: "pipe",
        timeout: 5_000,
      });
      modifiedFiles.push(edit.path);
    }

    diffPatch = execFileSync("git", ["diff", "--", ...modifiedFiles], {
      cwd: workspaceDir,
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 1024 * 1024,
    });

    if (input.vitestTarget) {
      const vitestBin = join(repoRoot, "node_modules", "vitest", "vitest.mjs");
      try {
        const out = execFileSync(
          process.execPath,
          [vitestBin, "run", "--", input.vitestTarget],
          {
            cwd: workspaceDir,
            encoding: "utf8",
            timeout: 30_000,
            maxBuffer: 1024 * 1024,
            env: buildSandboxEnv(workspaceDir),
          },
        );
        testPassed = true;
        testOutput = out.slice(-2_000);
      } catch (err) {
        testPassed = false;
        const stdout = (err as { stdout?: string })?.stdout ?? "";
        const stderr = (err as { stderr?: string })?.stderr ?? "";
        testOutput = `${stdout}\n${stderr}`.trim().slice(-2_000) || "Vitest run failed.";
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

export async function handleSandboxWorkerRequest(req: Request): Promise<Response> {
  if (isBrowserOriginatedRequest(req)) {
    return internalJsonResponse(SERVICE_NAME, { success: false, error: "Browser requests forbidden" }, 403);
  }
  const url = new URL(req.url);
  if (url.pathname === "/health" && req.method === "GET") {
    return internalJsonResponse(SERVICE_NAME, { status: "healthy", service: SERVICE_NAME });
  }
  const auth = verifyInternalServiceRequest(req);
  if (!auth.ok) {
    return internalJsonResponse(SERVICE_NAME, { success: false, error: auth.error }, auth.status);
  }
  if (url.pathname === "/worktree-proposal" && req.method === "POST") {
    try {
      const payload = (await req.json()) as {
        edits?: Array<{ path: string; newContent: string }>;
        vitestTarget?: string;
      };
      if (!Array.isArray(payload.edits)) {
        return internalJsonResponse(SERVICE_NAME, { success: false, error: "edits array required" }, 400);
      }
      const result = executeIsolatedWorktreeProposal({
        edits: payload.edits,
        vitestTarget: payload.vitestTarget,
      });
      return internalJsonResponse(SERVICE_NAME, { success: true, data: result });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Worktree proposal failed";
      return internalJsonResponse(SERVICE_NAME, { success: false, error: message }, 400);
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
