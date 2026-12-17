/**
 * Privileged admin (SUPER_ADMIN & OWNER) MFA rollout policy.
 *
 * Production default is "required" (fail closed) unless an operator explicitly
 * sets `SUPER_ADMIN_MFA_ENFORCEMENT=warn` for a documented temporary rollout
 * window (with an optional `SUPER_ADMIN_MFA_REQUIRED_AFTER` ISO-8601 deadline).
 * Non-production (development/test) defaults to "warn" unless opted into
 * "required" or past the deadline.
 *
 * Note: An account that already has MFA enabled is ALWAYS challenged on login,
 * regardless of whether `mode` is "warn" or "required".
 *
 * Env:
 * - SUPER_ADMIN_MFA_ENFORCEMENT=warn|required   (prod default: required; dev/test default: warn)
 * - SUPER_ADMIN_MFA_REQUIRED_AFTER=<ISO8601>    optional deadline; once past, MFA is required
 */
export const MFA_PRIVILEGED_ROLES = new Set(["SUPER_ADMIN", "OWNER"] as const);

export function isMfaPrivilegedRole(role: string | null | undefined): role is "SUPER_ADMIN" | "OWNER" {
  return role === "SUPER_ADMIN" || role === "OWNER";
}

export type SuperAdminMfaPolicy = {
  mode: "warn" | "required";
  deadline: string | null;
  required: boolean;
  /** True when `SUPER_ADMIN_MFA_ENFORCEMENT` was explicitly set to `warn` in production. */
  explicitWarnOverride?: boolean;
};

export function getSuperAdminMfaPolicy(now = new Date()): SuperAdminMfaPolicy {
  const isProd = process.env.NODE_ENV === "production";
  const rawMode = (process.env.SUPER_ADMIN_MFA_ENFORCEMENT || "").toLowerCase().trim();
  const mode: "warn" | "required" =
    rawMode === "required"
      ? "required"
      : rawMode === "warn"
        ? "warn"
        : isProd
          ? "required"
          : "warn";

  const deadlineRaw = (process.env.SUPER_ADMIN_MFA_REQUIRED_AFTER || "").trim();
  let deadline: Date | null = null;
  let invalidDeadlineInProd = false;
  if (deadlineRaw) {
    const parsed = new Date(deadlineRaw);
    if (!Number.isNaN(parsed.getTime())) {
      deadline = parsed;
    } else if (isProd) {
      // Fail closed on malformed production deadline instead of silently ignoring it.
      invalidDeadlineInProd = true;
    }
  }
  const required =
    mode === "required" || invalidDeadlineInProd || (deadline !== null && now >= deadline);
  return {
    mode: required && invalidDeadlineInProd ? "required" : mode,
    deadline: deadline?.toISOString() ?? null,
    required,
    ...(isProd && rawMode === "warn" ? { explicitWarnOverride: true } : {}),
  };
}
