import { describe, expect, it } from "vitest";
import {
  CAPABILITY_STATUSES,
  canStoreStatus,
  deriveCapabilityStatus,
  isPubliclyAdvertisable,
  publicSummary,
} from "@/lib/grid/capability-status";
import {
  AGENT_COUNT,
  AGENT_WORKFORCE,
  AGENT_BY_SLUG,
  canDelegate,
  canReadCollection,
  canUseTool,
  mayDelegate,
} from "@/lib/grid/workforce";

/**
 * Capability status and workforce registry.
 *
 * Two invariants dominate:
 *   1. AVAILABLE cannot be asserted; it must be derived from a configured
 *      provider AND a recent passing test.
 *   2. An agent cannot hold a permission it was not granted, and a specialist
 *      cannot delegate.
 */

describe("deriveCapabilityStatus — the only route to AVAILABLE", () => {
  const fresh = new Date();
  const configured = { providerMapped: true, providerConfigured: true };

  it("is AVAILABLE only with a provider and a recent pass", () => {
    expect(
      deriveCapabilityStatus({
        ...configured,
        lastTestedAt: fresh,
        lastTestPassed: true,
        now: fresh,
      }),
    ).toBe("AVAILABLE");
  });

  it("is NOT_CONFIGURED when no provider is mapped", () => {
    expect(
      deriveCapabilityStatus({
        providerMapped: false,
        providerConfigured: false,
        lastTestedAt: null,
        lastTestPassed: null,
      }),
    ).toBe("NOT_CONFIGURED");
  });

  it("is NOT_CONFIGURED when a provider is mapped but holds no credential", () => {
    // This is the exact situation in this environment: nineteen adapters exist,
    // none is configured. The capability must not read as available or untested-
    // but-promising.
    expect(
      deriveCapabilityStatus({
        providerMapped: true,
        providerConfigured: false,
        lastTestedAt: null,
        lastTestPassed: null,
      }),
    ).toBe("NOT_CONFIGURED");
  });

  it("is NOT_TESTED when configured but never exercised", () => {
    expect(
      deriveCapabilityStatus({ ...configured, lastTestedAt: null, lastTestPassed: null }),
    ).toBe("NOT_TESTED");
  });

  it("is FAILED when the last test did not pass", () => {
    expect(
      deriveCapabilityStatus({ ...configured, lastTestedAt: new Date(), lastTestPassed: false }),
    ).toBe("FAILED");
  });

  it("expires stale evidence rather than trusting a two-month-old pass", () => {
    const old = new Date(Date.now() - 90 * 86_400_000);
    expect(
      deriveCapabilityStatus({ ...configured, lastTestedAt: old, lastTestPassed: true }),
    ).toBe("NOT_TESTED");
  });

  it("lets a recorded block outrank a passing test", () => {
    // A licence refusal does not become acceptable because the code works.
    expect(
      deriveCapabilityStatus({
        ...configured,
        lastTestedAt: fresh,
        lastTestPassed: true,
        blockedReason: "Upstream licence forbids commercial use.",
        now: fresh,
      }),
    ).toBe("BLOCKED");
  });
});

describe("canStoreStatus — AVAILABLE cannot be written by hand", () => {
  it("refuses AVAILABLE when the evidence does not support it", () => {
    const result = canStoreStatus("AVAILABLE", "NOT_TESTED");
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("NOT_TESTED");
  });

  it("allows AVAILABLE when the derivation agrees", () => {
    expect(canStoreStatus("AVAILABLE", "AVAILABLE").ok).toBe(true);
  });

  it("always allows a downgrade, because pulling a capability must be easy", () => {
    for (const derived of CAPABILITY_STATUSES) {
      expect(canStoreStatus("BLOCKED", derived).ok).toBe(true);
      expect(canStoreStatus("FAILED", derived).ok).toBe(true);
      expect(canStoreStatus("NOT_CONFIGURED", derived).ok).toBe(true);
    }
  });
});

describe("advertisement", () => {
  it("requires both a listing flag and AVAILABLE status", () => {
    expect(isPubliclyAdvertisable({ status: "AVAILABLE", publiclyListed: true })).toBe(true);
    expect(isPubliclyAdvertisable({ status: "AVAILABLE", publiclyListed: false })).toBe(false);
    expect(isPubliclyAdvertisable({ status: "NOT_TESTED", publiclyListed: true })).toBe(false);
  });

  it("says so plainly when nothing is available", () => {
    const summary = publicSummary([
      { status: "NOT_CONFIGURED", publiclyListed: true },
      { status: "NOT_TESTED", publiclyListed: true },
    ]);
    expect(summary.available).toBe(0);
    expect(summary.sentence).toContain("No capability is currently confirmed");
  });
});

describe("workforce registry", () => {
  it("holds fifteen specialists, not thousands", () => {
    expect(AGENT_COUNT).toBe(15);
    expect(AGENT_BY_SLUG.size).toBe(15);
  });

  it("gives every agent a unique slug and a falsifiable purpose", () => {
    const slugs = new Set<string>();
    for (const agent of AGENT_WORKFORCE) {
      expect(slugs.has(agent.slug), `duplicate slug ${agent.slug}`).toBe(false);
      slugs.add(agent.slug);
      // "Helps with everything" would pass a length check but fail this one.
      expect(agent.purpose.length, `${agent.slug} purpose too short`).toBeGreaterThan(40);
      expect(agent.responsibilities.length, `${agent.slug} has no responsibilities`).toBeGreaterThan(0);
      expect(agent.escalationRules.length, `${agent.slug} has no escalation rule`).toBeGreaterThan(0);
    }
  });

  it("names a capability for every agent, so NOT_CONFIGURED propagates", () => {
    for (const agent of AGENT_WORKFORCE) {
      expect(agent.requiresCapability, agent.slug).toBeTruthy();
    }
  });

  it("gives specialists no delegation rights", () => {
    for (const agent of AGENT_WORKFORCE) {
      if (agent.tier === "specialist") {
        expect(agent.canDelegateTo, `${agent.slug} must not delegate`).toEqual([]);
        expect(mayDelegate(agent.slug)).toBe(false);
      }
    }
  });

  it("restricts delegation to the declared lists", () => {
    expect(canDelegate("executive-orchestrator", "research-intelligence").ok).toBe(true);
    // A specialist cannot delegate at all.
    expect(canDelegate("research-intelligence", "communication").ok).toBe(false);
    // And an orchestrator cannot delegate to itself.
    expect(canDelegate("executive-orchestrator", "executive-orchestrator").ok).toBe(false);
  });

  it("denies delegation to an agent that does not exist", () => {
    const result = canDelegate("executive-orchestrator", "ghost-agent");
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("Unknown agent");
  });

  it("treats tool permissions as a closed list", () => {
    // Granted.
    expect(canUseTool("research-intelligence", "knowledge.search")).toBe(true);
    // Not granted, even though the tool exists elsewhere.
    expect(canUseTool("communication", "web.fetch")).toBe(false);
    // Unknown agent.
    expect(canUseTool("ghost", "knowledge.search")).toBe(false);
    // Unknown tool.
    expect(canUseTool("research-intelligence", "shell.exec")).toBe(false);
  });

  it("treats knowledge access as a closed list", () => {
    expect(canReadCollection("research-intelligence", "internal-knowledge")).toBe(true);
    // The support agent may read public material only.
    expect(canReadCollection("customer-support", "internal-knowledge")).toBe(false);
    expect(canReadCollection("customer-support", "public-knowledge")).toBe(true);
    expect(canReadCollection("communication", "customer-private")).toBe(false);
  });

  it("gives the writer agents no code-execution tool", () => {
    // The drafting and comms agents must not be able to shell out.
    for (const slug of ["communication", "business-operations", "workflow-automation", "data-analysis"]) {
      const agent = AGENT_BY_SLUG.get(slug)!;
      expect(agent.toolPermissions.some((t) => /exec|shell|bash|spawn/.test(t)), slug).toBe(false);
    }
  });

  it("keeps execution limits finite and positive", () => {
    for (const agent of AGENT_WORKFORCE) {
      expect(agent.limits.maxSteps).toBeGreaterThan(0);
      expect(agent.limits.maxSteps).toBeLessThanOrEqual(20);
      expect(agent.limits.timeoutSec).toBeGreaterThan(0);
      expect(agent.limits.maxTokensPerStep).toBeGreaterThan(0);
    }
  });
});
