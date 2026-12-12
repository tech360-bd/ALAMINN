/**
 * Capability status — the rule that stops the Grid advertising what it cannot do.
 *
 * The directive names five states: AVAILABLE, NOT_CONFIGURED, NOT_TESTED,
 * BLOCKED, FAILED. The trap they exist to prevent is subtle: a capability that
 * is configured, wired up and *probably* working will drift to AVAILABLE because
 * nothing stops it. So `AVAILABLE` here is not a value anyone can set. It is a
 * verdict derived from two observations that must both be present:
 *
 *   · a provider serving the capability is actually configured, and
 *   · a real test of that capability passed, recently.
 *
 * Anything else resolves to a lower state. The API accepts a requested status
 * and then *checks it*; it does not store what it was told.
 */

export const CAPABILITY_STATUSES = [
  "AVAILABLE",
  "NOT_CONFIGURED",
  "NOT_TESTED",
  "BLOCKED",
  "FAILED",
] as const;

export type CapabilityStatus = (typeof CAPABILITY_STATUSES)[number];

export function isCapabilityStatus(value: string): value is CapabilityStatus {
  return (CAPABILITY_STATUSES as readonly string[]).includes(value);
}

export const CAPABILITY_STATUS_MEANING: Record<CapabilityStatus, string> = {
  AVAILABLE: "A provider is configured and a real test passed. The only status that may be advertised.",
  NOT_CONFIGURED: "No provider credentials or endpoint exist for this capability. Nothing can run.",
  NOT_TESTED: "A provider is configured but the capability has never been exercised. Configuration is not proof.",
  BLOCKED: "Something outside this system prevents use — a licence, a permission or an infrastructure gap.",
  FAILED: "Tests exist and the most recent one did not pass.",
};

export const CAPABILITY_STATUS_TONE: Record<CapabilityStatus, string> = {
  AVAILABLE:
    "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200",
  NOT_CONFIGURED:
    "border-ink-300 bg-ink-50 text-ink-600 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200/70",
  NOT_TESTED:
    "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200",
  BLOCKED:
    "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200",
  FAILED:
    "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200",
};

/** How long a passing test remains evidence, per capability. */
export const TEST_FRESHNESS_DAYS = 30;

export type CapabilityFacts = {
  /** Is a provider mapped to this capability at all? */
  providerMapped: boolean;
  /** Is that provider actually holding credentials or a reachable endpoint? */
  providerConfigured: boolean;
  /** When the capability was last really exercised. */
  lastTestedAt: Date | string | null;
  /** Whether that exercise passed. */
  lastTestPassed: boolean | null;
  /** A recorded reason it cannot be used, e.g. a licence refusal. */
  blockedReason?: string | null;
  /** Overrides test freshness for capabilities that cannot be retested often. */
  now?: Date;
};

/**
 * Derive the truth from the facts.
 *
 * Order matters and is deliberate:
 *   blocked  → a recorded external block outranks everything, because no amount
 *              of successful testing makes a licence violation acceptable.
 *   no provider / unconfigured → NOT_CONFIGURED
 *   never tested → NOT_TESTED
 *   last test failed → FAILED
 *   last test passed but stale → NOT_TESTED (evidence expired)
 *   else → AVAILABLE
 */
export function deriveCapabilityStatus(facts: CapabilityFacts): CapabilityStatus {
  if (facts.blockedReason && facts.blockedReason.trim().length > 0) return "BLOCKED";

  if (!facts.providerMapped || !facts.providerConfigured) return "NOT_CONFIGURED";

  if (!facts.lastTestedAt) return "NOT_TESTED";
  if (facts.lastTestPassed === null) return "NOT_TESTED";
  if (facts.lastTestPassed === false) return "FAILED";

  // A pass from two months ago does not describe today's system.
  const now = facts.now ?? new Date();
  const tested = new Date(facts.lastTestedAt);
  if (Number.isNaN(tested.getTime())) return "NOT_TESTED";
  const ageDays = (now.getTime() - tested.getTime()) / 86_400_000;
  if (ageDays > TEST_FRESHNESS_DAYS) return "NOT_TESTED";

  return "AVAILABLE";
}

/**
 * Whether a requested status may be stored.
 *
 * The API calls this before writing. A request to set AVAILABLE on a capability
 * whose derived status is NOT_TESTED is refused with the reason, rather than
 * stored and then contradicted by the console. Refusing at the boundary is what
 * keeps the database from holding two disagreeing claims.
 */
export function canStoreStatus(
  requested: CapabilityStatus,
  derived: CapabilityStatus,
): { ok: boolean; reason?: string } {
  // Downgrades are always allowed: an operator may pull a capability at any time.
  if (requested !== "AVAILABLE") return { ok: true };

  if (derived === "AVAILABLE") return { ok: true };

  return {
    ok: false,
    reason: `AVAILABLE cannot be recorded: the evidence supports ${derived}. ${CAPABILITY_STATUS_MEANING[derived]}`,
  };
}

/** Whether a capability may appear on the public site. */
export function isPubliclyAdvertisable(capability: {
  status: string;
  publiclyListed: boolean;
}): boolean {
  return capability.publiclyListed && capability.status === "AVAILABLE";
}

/**
 * The one-line summary the public page prints.
 *
 * Returns null when nothing is advertisable, so the page can say "we have not
 * confirmed any capability yet" rather than rendering an empty grid that reads
 * as a broken page.
 */
export function publicSummary(capabilities: readonly { status: string; publiclyListed: boolean }[]): {
  available: number;
  total: number;
  sentence: string;
} {
  const listed = capabilities.filter((c) => c.publiclyListed);
  const available = listed.filter((c) => c.status === "AVAILABLE").length;
  return {
    available,
    total: listed.length,
    sentence:
      available === 0
        ? "No capability is currently confirmed as available. This section lists what we are building and tests we have not yet passed."
        : `${available} of ${listed.length} listed capabilities are confirmed by a passing test.`,
  };
}
