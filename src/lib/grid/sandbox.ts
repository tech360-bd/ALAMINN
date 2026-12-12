/**
 * Secure execution — and an honest account of what this host can enforce.
 *
 * The directive asks for container-grade isolation: non-root, per-task workspace,
 * CPU/RAM/time limits, restricted egress, explicit mounts, no secret inheritance.
 * That is the right target. This module's job is to *check* whether the running
 * host provides it, and to refuse execution when it does not.
 *
 * The alternative — assuming isolation because the code is careful — is the
 * failure this module exists to prevent. A careful executor on a host that
 * shares the production filesystem is not isolated; it is well-mannered.
 *
 * Detection is by observation, not configuration:
 *   · `/.dockerenv` or a cgroup containing "docker"/"kubepod" → container
 *   · the presence of a runsc/gVisor marker is NOT assumed
 *   · no container → the strongest available fallback is a per-task temp
 *     directory, which is filesystem separation but NOT a security boundary.
 *
 * The fallback is reported as `process-jail` with `available: false` for
 * anything stronger than "advisory". A capability that needs real isolation is
 * therefore BLOCKED on a host like this one, and says so.
 */

import { existsSync, readFileSync } from "node:fs";

export type SandboxKind = "container" | "process-jail" | "worktree" | "none";

export type SandboxCapability = {
  kind: SandboxKind;
  /** True only when the host genuinely enforces the boundary described. */
  available: boolean;
  /** What was observed, in plain terms, for the console to show. */
  evidence: string;
  /** What is missing, when available is false. */
  missing: string[];
  limits: {
    cpu: boolean;
    memory: boolean;
    timeout: boolean;
    networkEgress: boolean;
    filesystem: boolean;
    nonRoot: boolean;
    secretsIsolated: boolean;
  };
};

/**
 * Observe the host.
 *
 * Deliberately synchronous and cheap: this is called by routes that must decide
 * whether to refuse work, and a slow probe would tempt callers to cache it into
 * a lie.
 */
export function detectSandbox(): SandboxCapability {
  const evidence: string[] = [];
  const missing: string[] = [];

  // 1. Container detection from the filesystem, not from an env var we set.
  const inDocker = existsSync("/.dockerenv");
  let cgroup = "";
  try {
    cgroup = readFileSync("/proc/1/cgroup", "utf8");
  } catch {
    // Not Linux, or no access. Either way we cannot claim a container.
  }
  const cgroupSaysContainer = /docker|kubepods|containerd|gvisor|runsc/i.test(cgroup);
  if (inDocker) evidence.push("/.dockerenv present");
  if (cgroupSaysContainer) evidence.push("cgroup indicates a container runtime");

  const isContainer = inDocker || cgroupSaysContainer;

  // 2. Non-root check.
  let uid = -1;
  try {
    uid = typeof process.getuid === "function" ? process.getuid() : -1;
  } catch {
    uid = -1;
  }
  const nonRoot = uid > 0;
  if (uid === 0) missing.push("process runs as root (uid 0); a non-root worker is required");
  else if (uid > 0) evidence.push(`process runs as uid ${uid}`);

  // 3. Can we actually impose a memory ceiling? Read the cgroup limit.
  let memoryLimited = false;
  try {
    const raw = readFileSync("/sys/fs/cgroup/memory.max", "utf8").trim();
    if (raw && raw !== "max") {
      memoryLimited = true;
      evidence.push(`cgroup memory.max = ${raw}`);
    }
  } catch {
    // v1 or unavailable; not fatal.
  }

  // 4. Are we inside a namespace that hides the host filesystem? We cannot
  //    prove that from inside. Absence of proof is recorded as absence.
  const filesystemIsolated = isContainer;
  if (!filesystemIsolated) missing.push("no container boundary; the host filesystem is reachable");

  // 5. Secrets: the process environment holds production credentials. Any child
  //    we spawn inherits them unless we strip the env, which is possible — but
  //    that is mitigation, not isolation.
  const secretsIsolated = false;
  missing.push(
    "child processes inherit the parent environment; secrets must be stripped by the caller and cannot be considered isolated",
  );

  const networkEgress = false;
  missing.push("no egress filter is enforced by this process; network restriction requires a container network policy");

  const timeout = true; // enforceable in-process with AbortSignal
  const cpu = isContainer; // CPU quotas need a cgroup we control
  if (!cpu) missing.push("no cgroup CPU quota is imposed on this process");

  if (isContainer && nonRoot && memoryLimited) {
    return {
      kind: "container",
      available: true,
      evidence: evidence.join("; "),
      missing: ["egress filtering is not enforced (see note)"],
      limits: {
        cpu: true,
        memory: true,
        timeout: true,
        networkEgress: false,
        filesystem: true,
        nonRoot: true,
        secretsIsolated: false,
      },
    };
  }

  // Container-ish but not enough for code execution.
  const kind: SandboxKind = isContainer ? "container" : "process-jail";
  return {
    kind,
    available: false,
    evidence: evidence.length > 0 ? evidence.join("; ") : "no isolation evidence found",
    missing,
    limits: {
      cpu,
      memory: memoryLimited,
      timeout,
      networkEgress,
      filesystem: filesystemIsolated,
      nonRoot,
      secretsIsolated,
    },
  };
}

/**
 * A capability that is blocked specifically because the host cannot isolate it.
 *
 * Named so routes and tests can assert on the reason rather than on a string.
 */
export const SANDBOX_BLOCKED_REASON =
  "Code execution is disabled: this host cannot enforce container isolation, non-root execution and egress restriction. Enabling it would run untrusted generated code with production credentials in reach.";

/**
 * Refuse to run code when the host cannot isolate it.
 *
 * Every executor calls this first. It throws rather than returning a boolean so
 * that a forgotten check is a loud failure at the call site, not a silent run.
 */
export function assertExecutionAllowed(sandbox: SandboxCapability = detectSandbox()): void {
  if (!sandbox.available) {
    throw new Error(
      `${SANDBOX_BLOCKED_REASON} Observed: ${sandbox.evidence}. Missing: ${sandbox.missing.join("; ")}.`,
    );
  }
}

/**
 * Describe the limits an executor would apply, for the console.
 *
 * Returned even when execution is blocked, so an operator can see exactly what
 * *would* be enforced and what is missing — a bare "disabled" tells them nothing
 * about how to fix it.
 */
export function describeLimits(sandbox: SandboxCapability = detectSandbox()) {
  return {
    kind: sandbox.kind,
    available: sandbox.available,
    timeoutSec: 60,
    memoryLimitMb: sandbox.limits.memory ? 512 : null,
    cpuShares: sandbox.limits.cpu ? 512 : null,
    egress: sandbox.limits.networkEgress ? "filtered" : "unrestricted",
    secretsInherited: !sandbox.limits.secretsIsolated,
    mounts: [] as string[],
  };
}

/**
 * Report whether a container runtime looks available to this host.
 *
 * This deliberately does not shell out. Two reasons:
 *
 *   1. Spawning a process to answer a read-only question makes a request handler
 *      depend on process execution — the exact capability the Grid withholds
 *      from agents. A static scan cannot distinguish a fixed `--version` probe
 *      from an injectable one, and it should not have to.
 *   2. A CLI being installed is not permission to use it. Reaching a container
 *      socket is equivalent to host access, which is the escape the sandbox
 *      exists to prevent.
 *
 * So this inspects the filesystem only, and the result is advisory: it explains
 * what could be configured, and never gates execution on its own.
 */
export function describeDockerAvailability(): { present: boolean; note: string } {
  const socketPresent = existsSync("/var/run/docker.sock") || existsSync("/run/docker.sock");
  const binaryPresent = ["/usr/bin/docker", "/usr/local/bin/docker", "/opt/bin/docker"].some((candidate) =>
    existsSync(candidate),
  );

  if (socketPresent) {
    return {
      present: true,
      note: "A container socket is visible to this process. It is deliberately not used for agent execution: reaching that socket is equivalent to host access, so the Grid refuses to treat it as a sandbox.",
    };
  }
  if (binaryPresent) {
    return {
      present: true,
      note: "A container CLI is installed but no socket is reachable, so it could not start a container from here. Execution remains disabled.",
    };
  }
  return {
    present: false,
    note: "No container runtime was found on this host. Isolated execution needs one; until it exists, code execution stays disabled.",
  };
}
