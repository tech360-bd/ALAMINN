/**
 * Password policy — one standard for every password entry point.
 * -----------------------------------------------------------
 * Registration, user reset, staff reset and admin password updates all call
 * `validatePassword()`. Previously staff routes required 10 characters while
 * executive (Command Center) accounts required only 8.
 *
 * Selected standard: at least 10 characters (code points), at most 128, and
 * not entirely whitespace. This keeps the existing staff requirement and
 * raises the executive minimum; NIST SP 800-63B's floor is 8, so 10 leaves
 * margin without forcing a reset for existing accounts — the policy applies
 * when a password is set or changed, never at sign-in.
 *
 * The byte cap exists because the previous bcrypt-only policy had to reject
 * anything over 72 bytes; scrypt has no such limit, but an upper bound keeps
 * hashing cost predictable.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_MAX_BYTES = 512;

export type PasswordPolicyError = { code: string; message: string };

export function validatePassword(password: unknown): PasswordPolicyError | null {
  if (typeof password !== "string" || password.length === 0) {
    return { code: "password_required", message: "Password is required." };
  }
  const characters = [...password].length;
  if (characters < PASSWORD_MIN_LENGTH) {
    return {
      code: "password_too_short",
      message: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
    };
  }
  if (characters > PASSWORD_MAX_LENGTH) {
    return {
      code: "password_too_long",
      message: `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`,
    };
  }
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
    return {
      code: "password_too_long",
      message: `Password must be at most ${PASSWORD_MAX_BYTES} UTF-8 bytes.`,
    };
  }
  if (password.trim().length === 0) {
    return { code: "password_too_simple", message: "Password cannot be only whitespace." };
  }
  return null;
}

/**
 * @deprecated Use `validatePassword()`. Kept so existing imports keep working
 * during the transition; it is the same policy.
 */
export const validateAdminPassword = validatePassword;
