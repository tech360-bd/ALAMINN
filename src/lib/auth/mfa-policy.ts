/**
 * SUPER_ADMIN MFA rollout policy.
 *
 * Default is "warn" to avoid lockout during migration: SUPER_ADMINs can log in
 * but receive mfaSetupRequired and are prompted to enroll. Operators move to
 * required mode after confirming every active SUPER_ADMIN has enrolled.
 *
 * Env:
 * - SUPER_ADMIN_MFA_ENFORCEMENT=warn|required   (default: warn)
 * - SUPER_ADMIN_MFA_REQUIRED_AFTER=<ISO8601>    optional deadline; once past, MFA is required
 */
export type SuperAdminMfaPolicy = {
  mode: "warn" | "required";
  deadline: string | null;
  required: boolean;
};

export function getSuperAdminMfaPolicy(now = new Date()): SuperAdminMfaPolicy {
  const rawMode = (process.env.SUPER_ADMIN_MFA_ENFORCEMENT || "warn").toLowerCase().trim();
  const mode: "warn" | "required" = rawMode === "required" ? "required" : "warn";
  const deadlineRaw = (process.env.SUPER_ADMIN_MFA_REQUIRED_AFTER || "").trim();
  let deadline: Date | null = null;
  if (deadlineRaw) {
    const parsed = new Date(deadlineRaw);
    if (!Number.isNaN(parsed.getTime())) deadline = parsed;
  }
  const required = mode === "required" || (deadline !== null && now >= deadline);
  return { mode, deadline: deadline?.toISOString() ?? null, required };
}
