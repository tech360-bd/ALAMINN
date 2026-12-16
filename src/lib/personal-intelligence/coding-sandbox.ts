/**
 * Authorized Coding Agent & Isolated Worktree Sandbox (Section 10)
 * ================================================================
 * Enables the Private Owner Alamin AI Coding Agent to inspect authorized
 * repository paths, create isolated git worktrees in `/tmp`, propose/apply
 * bounded edits inside the isolated worktree, execute allowlisted checks,
 * and generate a clean `git diff` + rollback instructions for owner review.
 *
 * Strict Non-Bypassable Execution Rules:
 *  - NO unrestricted shell (`sh -c` is never exposed to caller strings).
 *  - NO access to `.env*`, `.git/config`, `.git/credentials`, `*.pem`, `*.key`,
 *    `/etc/*`, `/root/*`, `docker.sock`, or paths traversing `..`.
 *  - Only allowlisted relative directories (`src/`, `tests/`, `docs/`, `prisma/`)
 *    and allowlisted verification commands (`vitest_file`, `typecheck`, `git_status`, `git_diff`)
 *    may run.
 *  - NEVER pushes, merges, deploys, or mutates the primary checkout's working tree
 *    when staging proposed code changes.
 */

import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize, relative, resolve } from "node:path";

const ALLOWED_TOP_PREFIXES = ["src/", "tests/", "docs/", "prisma/", "package.json", "tsconfig.json"];

const FORBIDDEN_PATH_PATTERNS: RegExp[] = [
  /(?:^|\/)\.env(?:\.|$)/i,
  /(?:^|\/)\.git(?:\/|$)/i,
  /\.(?:pem|key|p12|pfx|crt|sqlite|db)$/i,
  /(?:^|\/)(?:node_modules|\.next|dist|coverage)(?:\/|$)/i,
  /(?:secret|credential|id_rsa|docker\.sock)/i,
];

export const ALLOWLISTED_CHECK_COMMANDS = [
  "git_status",
  "git_diff",
  "vitest_unit_target",
  "prisma_validate",
] as const;
export type AllowlistedCheckCommand = (typeof ALLOWLISTED_CHECK_COMMANDS)[number];

/** Validate that `relPath` stays strictly inside `repoRoot` and never touches secrets. */
export function assertAuthorizedRepoPath(relPath: string, repoRoot = process.cwd()): string {
  const trimmed = relPath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!trimmed || trimmed.includes("\0") || trimmed.split("/").includes("..")) {
    throw Object.assign(new Error(`Blocked path traversal or empty path: '${relPath}'`), {
      code: "PATH_DISALLOWED",
    });
  }
  const normalized = normalize(trimmed).replace(/\\/g, "/");
  if (normalized.startsWith("..") || normalized.startsWith("/")) {
    throw Object.assign(new Error(`Path escapes repository boundary: '${relPath}'`), {
      code: "PATH_DISALLOWED",
    });
  }
  for (const pat of FORBIDDEN_PATH_PATTERNS) {
    if (pat.test(normalized)) {
      throw Object.assign(new Error(`Access to sensitive/excluded path is forbidden: '${relPath}'`), {
        code: "SECRET_PATH_BLOCKED",
      });
    }
  }
  const matchesAllowedPrefix = ALLOWED_TOP_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(prefix)
  );
  if (!matchesAllowedPrefix) {
    throw Object.assign(
      new Error(`Path '${normalized}' is outside allowlisted repository prefixes (${ALLOWED_TOP_PREFIXES.join(", ")}).`),
      { code: "PREFIX_NOT_ALLOWLISTED" }
    );
  }
  const full = resolve(repoRoot, normalized);
  const relCheck = relative(resolve(repoRoot), full).replace(/\\/g, "/");
  if (relCheck.startsWith("..") || relCheck !== normalized) {
    throw Object.assign(new Error(`Resolved path escaped root: '${relPath}'`), {
      code: "PATH_DISALLOWED",
    });
  }

  // Symlink escape guard: inspect every existing path segment and final realpath
  const resolvedRoot = existsSync(repoRoot) ? realpathSync(repoRoot) : resolve(repoRoot);
  const parts = normalized.split("/");
  let cursor = resolve(repoRoot);
  for (const seg of parts) {
    cursor = join(cursor, seg);
    try {
      const lst = lstatSync(cursor);
      if (lst.isSymbolicLink()) {
        throw Object.assign(new Error(`Symlink access inside repository sandbox is forbidden: '${relPath}'`), {
          code: "SYMLINK_BLOCKED",
        });
      }
    } catch (err) {
      if ((err as { code?: string })?.code === "SYMLINK_BLOCKED") throw err;
      // Non-existent leaf segment during file creation inside worktree is fine
      break;
    }
  }
  if (existsSync(full)) {
    const realTarget = realpathSync(full);
    const realRel = relative(resolvedRoot, realTarget).replace(/\\/g, "/");
    if (realRel.startsWith("..") || realRel.startsWith("/")) {
      throw Object.assign(new Error(`Realpath escapes repository boundary: '${relPath}'`), {
        code: "SYMLINK_BLOCKED",
      });
    }
  }
  return full;
}

/** Reject any raw shell string that is not in the fixed allowlist. */
export function assertAllowlistedCommand(commandId: string): AllowlistedCheckCommand {
  if (!(ALLOWLISTED_CHECK_COMMANDS as readonly string[]).includes(commandId)) {
    throw Object.assign(
      new Error(`Disallowed command '${commandId}'. Arbitrary shell execution is prohibited.`),
      { code: "COMMAND_DISALLOWED" }
    );
  }
  return commandId as AllowlistedCheckCommand;
}

export function inspectAuthorizedFile(relPath: string, maxLines = 180, repoRoot = process.cwd()) {
  const full = assertAuthorizedRepoPath(relPath, repoRoot);
  if (!existsSync(full) || !statSync(full).isFile()) {
    throw new Error(`Authorized file not found: ${relPath}`);
  }
  const content = readFileSync(full, "utf8");
  const lines = content.split("\n");
  return {
    path: relPath,
    totalLines: lines.length,
    excerpt: lines.slice(0, Math.min(maxLines, 400)).join("\n"),
  };
}

export function listAuthorizedDirectory(relDir = "src/lib", repoRoot = process.cwd()) {
  const cleaned = relDir.replace(/\/+$/, "");
  const full = assertAuthorizedRepoPath(`${cleaned}/index.ts`, repoRoot);
  const dirPath = dirname(full);
  if (!existsSync(dirPath) || !statSync(dirPath).isDirectory()) {
    throw new Error(`Authorized directory not found: ${relDir}`);
  }
  const entries = readdirSync(dirPath, { withFileTypes: true })
    .filter((e) => !e.name.startsWith("."))
    .slice(0, 80)
    .map((e) => ({
      name: e.name,
      kind: e.isDirectory() ? "directory" : "file",
    }));
  return { directory: cleaned, entries };
}

export interface IsolatedWorkspaceRunResult {
  workspaceId: string;
  isolatedDir: string;
  modifiedFiles: string[];
  diffPatch: string;
  testPassed: boolean;
  testOutput: string;
  rollbackInstruction: string;
  cleanedUp: boolean;
}

const VITEST_TARGET_RE = /^tests\/[A-Za-z0-9_./-]+\.(?:test|spec)\.[cm]?[jt]sx?$/;

/**
 * Minimal allowlisted environment for isolated sandbox test execution.
 * NEVER passes host `process.env` secrets (JWT_SECRET, DATABASE_URL, SMTP, API keys).
 */
export function buildSandboxEnv(workspaceDir: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
    HOME: workspaceDir,
    TMPDIR: workspaceDir,
    TMP: workspaceDir,
    TEMP: workspaceDir,
    NODE_ENV: "test",
    CI: "1",
    NO_COLOR: "1",
    LANG: "C.UTF-8",
  };
}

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

  // Validate all target paths BEFORE creating worktree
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
          }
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
    // Always attempt cleanup; capture true result below when returning normally.
    const cleaned = cleanupWorktree(repoRoot, workspaceDir);
    if (!cleaned) {
      testOutput = `${testOutput}\n[warning] isolated worktree cleanup did not fully complete`.trim().slice(-2_000);
    }
    // Store on symbol-free local flag via outer variable below.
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
