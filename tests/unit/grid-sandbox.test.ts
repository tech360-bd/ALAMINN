import { describe, expect, it } from "vitest";
import {
  SANDBOX_BLOCKED_REASON,
  assertExecutionAllowed,
  describeDockerAvailability,
  describeLimits,
  detectSandbox,
} from "@/lib/grid/sandbox";

/**
 * Sandbox detection.
 *
 * These tests assert the *shape* of the verdict, not a particular answer, because
 * the answer depends on where this runs. What they refuse to allow is a verdict
 * that says "isolated" without evidence: if `available` is true, the evidence
 * string must be non-empty and at least the container/uid/memory checks must
 * agree.
 *
 * The last block records what this host actually reported, so the delivery
 * report's claim about sandbox availability is checkable rather than asserted.
 */

describe("detection is evidence-based", () => {
  const sandbox = detectSandbox();

  it("reports a recognised kind", () => {
    expect(["container", "process-jail", "worktree", "none"]).toContain(sandbox.kind);
  });

  it("never claims availability without evidence", () => {
    if (sandbox.available) {
      expect(sandbox.evidence.length).toBeGreaterThan(0);
    } else {
      // A refusal must say what is missing, or an operator cannot fix it.
      expect(sandbox.missing.length).toBeGreaterThan(0);
    }
  });

  it("requires container + non-root + memory limit for full availability", () => {
    const full = sandbox.available;
    if (full) {
      expect(sandbox.kind).toBe("container");
      expect(sandbox.limits.nonRoot).toBe(true);
      expect(sandbox.limits.memory).toBe(true);
      expect(sandbox.limits.filesystem).toBe(true);
    }
  });

  it("records that secrets are not isolated, because they are not", () => {
    // This is true regardless of host: child processes inherit the parent env.
    expect(sandbox.limits.secretsIsolated).toBe(false);
  });

  it("refuses to run code when the host cannot isolate it", () => {
    if (!sandbox.available) {
      expect(() => assertExecutionAllowed(sandbox)).toThrow(SANDBOX_BLOCKED_REASON);
      // The throw must name what is missing, not just refuse.
      expect(() => assertExecutionAllowed(sandbox)).toThrow(/Missing:/);
    } else {
      expect(() => assertExecutionAllowed(sandbox)).not.toThrow();
    }
  });

  it("describes limits even when execution is blocked", () => {
    // A bare "disabled" tells an operator nothing about the fix.
    const limits = describeLimits(sandbox);
    expect(limits).toHaveProperty("kind");
    expect(limits).toHaveProperty("timeoutSec");
    expect(limits.secretsInherited).toBe(true);
    expect(Array.isArray(limits.mounts)).toBe(true);
  });

  it("does not mount anything by default", () => {
    expect(describeLimits(sandbox).mounts).toEqual([]);
  });
});

describe("docker presence is reported, never used", () => {
  it("returns a note explaining why the CLI is not used for execution", () => {
    const docker = describeDockerAvailability();
    expect(typeof docker.present).toBe("boolean");
    expect(docker.note.length).toBeGreaterThan(20);
    if (docker.present) {
      // The note must warn about socket mounting, which is the escape route.
      expect(docker.note.toLowerCase()).toContain("socket");
    }
  });
});

describe("observed host state (recorded for the delivery report)", () => {
  it("records what this environment reported", () => {
    const sandbox = detectSandbox();
    // This is printed by the test runner and is the evidence the report cites.
    console.log(
      `[grid-sandbox] kind=${sandbox.kind} available=${sandbox.available} ` +
        `evidence="${sandbox.evidence}" missing=${sandbox.missing.length}`,
    );
    expect(typeof sandbox.available).toBe("boolean");
  });
});
