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

import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, join, normalize, relative, resolve } from "node:path";
import { assertSafeOutboundUrl } from "@/lib/security/ssrf";

const ALLOWED_TOP_PREFIXES = ["src/", "tests/", "docs/", "prisma/", "package.json", "tsconfig.json"];
const ALLOWED_EDIT_PREFIXES = ["src/", "tests/", "docs/", "prisma/"];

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
  if (!trimmed || trimmed.startsWith("-") || trimmed.includes("\0") || trimmed.split("/").includes("..")) {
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
      new Error(`Path '${normalized}' is outside allowlisted repository prefixes (${ALLOWED_TOP_PREFIXES.join(/*turbopackIgnore: true*/ ", ")}).`),
      { code: "PREFIX_NOT_ALLOWLISTED" }
    );
  }
  const full = resolve(/*turbopackIgnore: true*/ repoRoot, normalized);
  const relCheck = relative(resolve(/*turbopackIgnore: true*/ repoRoot), full).replace(/\\/g, "/");
  if (relCheck.startsWith("..") || relCheck !== normalized) {
    throw Object.assign(new Error(`Resolved path escaped root: '${relPath}'`), {
      code: "PATH_DISALLOWED",
    });
  }

  // Symlink escape guard: inspect every existing path segment and final realpath
  const resolvedRoot = existsSync(/*turbopackIgnore: true*/ repoRoot) ? realpathSync(/*turbopackIgnore: true*/ repoRoot) : resolve(/*turbopackIgnore: true*/ repoRoot);
  const parts = normalized.split("/");
  let cursor = resolve(/*turbopackIgnore: true*/ repoRoot);
  for (const seg of parts) {
    cursor = join(/*turbopackIgnore: true*/ cursor, seg);
    try {
      const lst = lstatSync(/*turbopackIgnore: true*/ cursor);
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
  if (existsSync(/*turbopackIgnore: true*/ full)) {
    const realTarget = realpathSync(/*turbopackIgnore: true*/ full);
    const realRel = relative(resolvedRoot, realTarget).replace(/\\/g, "/");
    if (realRel.startsWith("..") || realRel.startsWith("/")) {
      throw Object.assign(new Error(`Realpath escapes repository boundary: '${relPath}'`), {
        code: "SYMLINK_BLOCKED",
      });
    }
  }
  return full;
}

/** Validate that `relPath` is eligible for proposed edits (excludes manifest/config files like package.json). */
export function assertAuthorizedEditPath(relPath: string, repoRoot = process.cwd()): string {
  const full = assertAuthorizedRepoPath(relPath, repoRoot);
  const normalized = normalize(relPath.trim().replace(/\\/g, "/").replace(/^\/+/, "")).replace(/\\/g, "/");
  if (!ALLOWED_EDIT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    throw Object.assign(
      new Error(`Path '${normalized}' is read-only; edits are limited to ${ALLOWED_EDIT_PREFIXES.join(", ")}.`),
      { code: "EDIT_PATH_DISALLOWED" }
    );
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
  // Read directly: a separate exists/stat check could race with a file swap.
  let content: string;
  try {
    content = readFileSync(/*turbopackIgnore: true*/ full, "utf8");
  } catch {
    throw new Error(`Authorized file not found: ${relPath}`);
  }
  const lines = content.split("\n");
  return {
    path: relPath,
    totalLines: lines.length,
    excerpt: lines.slice(0, Math.min(maxLines, 400)).join(/*turbopackIgnore: true*/ "\n"),
  };
}

export function listAuthorizedDirectory(relDir = "src/lib", repoRoot = process.cwd()) {
  const cleaned = relDir.replace(/\/+$/, "");
  const full = assertAuthorizedRepoPath(`${cleaned}/index.ts`, repoRoot);
  const dirPath = dirname(full);
  if (!existsSync(/*turbopackIgnore: true*/ dirPath) || !statSync(/*turbopackIgnore: true*/ dirPath).isDirectory()) {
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

export const VITEST_TARGET_RE = /^tests\/[A-Za-z0-9_./-]+\.(?:test|spec)\.[cm]?[jt]sx?$/;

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

const LOOPBACK_WORKER_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * Delegates an isolated worktree proposal to the out-of-process sandbox worker
 * (`scripts/coding-sandbox-worker.ts`). Zero subprocess execution runs inside
 * the Next.js web server process; when `CODING_SANDBOX_WORKER_URL` or
 * `INTERNAL_SERVICE_SECRET` is unset, execution fails closed.
 */
export async function dispatchIsolatedWorktreeProposal(input: {
  edits: Array<{ path: string; newContent: string }>;
  vitestTarget?: string;
  repoRoot?: string;
}): Promise<IsolatedWorkspaceRunResult> {
  const repoRoot = input.repoRoot ?? process.cwd();
  if (!input.edits.length || input.edits.length > 6) {
    throw new Error("Isolated workspace proposal requires 1–6 allowlisted file edits.");
  }

  for (const edit of input.edits) {
    assertAuthorizedEditPath(edit.path, repoRoot);
    if (edit.newContent.length > 100_000) {
      throw new Error(`Proposed content for ${edit.path} exceeds 100 KB limit.`);
    }
  }
  if (input.vitestTarget) {
    assertAuthorizedRepoPath(input.vitestTarget, repoRoot);
    if (!VITEST_TARGET_RE.test(input.vitestTarget)) {
      throw new Error("`vitestTarget` must be a safe test/spec file path under `tests/`.");
    }
    if (process.env.CODING_SANDBOX_ENABLE_EXECUTION !== "true") {
      throw Object.assign(
        new Error(
          "Privileged coding test execution is disabled (requires CODING_SANDBOX_ENABLE_EXECUTION=true backed by container isolation). Submit a diff-only proposal without vitestTarget.",
        ),
        { code: "SANDBOX_EXECUTION_DISABLED" },
      );
    }
  }

  const rawWorkerUrl = (process.env.CODING_SANDBOX_WORKER_URL || "").trim();
  const internalSecret = (process.env.INTERNAL_SERVICE_SECRET || "").trim();
  if (!rawWorkerUrl || internalSecret.length < 16) {
    throw Object.assign(
      new Error(
        "Isolated coding sandbox worker is not configured (set CODING_SANDBOX_WORKER_URL and INTERNAL_SERVICE_SECRET). In-process execution is disabled.",
      ),
      { code: "SANDBOX_WORKER_UNAVAILABLE" },
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawWorkerUrl);
  } catch {
    throw Object.assign(new Error("Invalid CODING_SANDBOX_WORKER_URL."), {
      code: "SANDBOX_WORKER_UNAVAILABLE",
    });
  }
  const host = parsed.hostname.toLowerCase();
  const isAllowedLoopbackHttp = parsed.protocol === "http:" && LOOPBACK_WORKER_HOSTS.has(host);
  if (!isAllowedLoopbackHttp) {
    try {
      await assertSafeOutboundUrl(rawWorkerUrl, { requireHttps: true, allowLoopbackInDev: false });
    } catch {
      throw Object.assign(
        new Error("CODING_SANDBOX_WORKER_URL must use loopback http:// or a public https:// endpoint."),
        { code: "SANDBOX_WORKER_UNAVAILABLE" },
      );
    }
  }

  const endpoint = new URL("/worktree-proposal", parsed.origin).toString();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${internalSecret}`,
    },
    body: JSON.stringify({
      edits: input.edits,
      vitestTarget: input.vitestTarget,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(45_000),
  }).catch(() => {
    throw Object.assign(new Error("Isolated coding sandbox worker is unreachable."), {
      code: "SANDBOX_WORKER_UNAVAILABLE",
    });
  });

  const body = (await response.json().catch(() => null)) as {
    success?: boolean;
    error?: string;
    data?: IsolatedWorkspaceRunResult;
  } | null;

  if (!response.ok || !body?.success || !body.data) {
    throw Object.assign(
      new Error(body?.error || `Sandbox worker rejected proposal (HTTP ${response.status}).`),
      { code: response.status >= 500 ? "SANDBOX_WORKER_UNAVAILABLE" : "WORKTREE_BLOCKED" },
    );
  }

  return body.data;
}
