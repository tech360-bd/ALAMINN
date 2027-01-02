/**
 * Defense-in-depth redaction for conversational memory and model context.
 *
 * This is deliberately a text sanitizer, not a secret manager. It recognizes
 * private-key blocks, common provider token shapes, credential URLs, JWTs and
 * labeled password/token/recovery-code fields. It never logs or returns the
 * removed value. Callers should still avoid asking for secrets in the first
 * place and should use the existing encrypted secret stores for real credentials.
 */

export const REDACTED_SECRET = "[redacted]";

const PRIVATE_KEY_BLOCK =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g;

const CREDENTIAL_SCHEME =
  /(?<![A-Za-z0-9])(Bearer|Basic)(\s+)[A-Za-z0-9._~+/=-]{8,}/gi;

const URL_CREDENTIALS =
  /(?<![A-Za-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/)([^\s/:@]+):([^\s/@]+)@/gi;

const KNOWN_SECRET_SHAPES = [
  /gh[pousr]_[A-Za-z0-9]{20,256}/g,
  /github_pat_[A-Za-z0-9_]{20,255}/g,
  /AKIA[0-9A-Z]{16}/g,
  /(?<![A-Za-z0-9])ak_live_[A-Za-z0-9]{16,}/g,
  /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{16,}/g,
  /(?<![A-Za-z0-9])(?:sk|csk|xai|nvapi)[-_][A-Za-z0-9_-]{16,}/g,
  /(?<![A-Za-z0-9])gsk_[A-Za-z0-9]{16,}/g,
  /(?<![A-Za-z0-9])hf_[A-Za-z0-9]{16,}/g,
  /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{30,}/g,
  /(?<![A-Za-z0-9])glpat-[A-Za-z0-9_-]{16,}/g,
  /(?<![A-Za-z0-9])xox[bpars]-[A-Za-z0-9-]{10,}/g,
  /(?<![A-Za-z0-9])mcp_live_[A-Za-z0-9_-]{16,}/g,
];

const SENSITIVE_FIELD =
  "password|passwd|secret|token|access[_-]?token|api[_-]?key|private[_-]?key|client[_-]?secret|recovery[_-]?code|authorization|cookie";

const QUOTED_SECRET_FIELD = new RegExp(
  `(["'])(${SENSITIVE_FIELD})\\1(\\s*[:=]\\s*)(["'])(?:\\\\.|(?!\\4)[\\s\\S])*\\4`,
  "gi",
);

const BARE_SECRET_FIELD = new RegExp(
  `\\b(${SENSITIVE_FIELD})\\b(\\s*[:=]\\s*)([^\\s,;&}\\])]+)`,
  "gi",
);

const HEADER_SECRET = new RegExp(
  `((?:set-)?cookie|authorization)(\\s*:\\s*)[^\\r\\n]*`,
  "gi",
);

const RECOVERY_CODE_FIELD =
  /\b(recovery(?:[_ -]?code)?|recovery[_-]?codes?)(\s*[:=]\s*)([A-Z0-9]{4}-[A-Z0-9]{4})/gi;

const OTP_FIELD =
  /\b(otp|one[- ]?time (?:code|password))(\s*[:=]\s*)(\d{4,8})/gi;

function redactJsonWebTokens(text: string): string {
  let out = "";
  let from = 0;
  let search = 0;
  for (;;) {
    const at = text.indexOf("eyJ", search);
    if (at === -1) break;
    const firstDot = text.indexOf(".", at + 3);
    if (firstDot === -1) break;
    const secondDot = text.indexOf(".", firstDot + 1);
    if (secondDot === -1) break;
    let end = secondDot + 1;
    while (end < text.length && /[A-Za-z0-9_-]/.test(text[end])) end++;
    const segments = [text.slice(at, firstDot), text.slice(firstDot + 1, secondDot), text.slice(secondDot + 1, end)];
    if (segments.every((segment) => segment.length >= 8 && /^[A-Za-z0-9_-]+$/.test(segment))) {
      out += `${text.slice(from, at)}${REDACTED_SECRET}`;
      from = end;
      search = end;
    } else {
      search = at + 3;
    }
  }
  return out + text.slice(from);
}

/**
 * Replace sensitive values while leaving ordinary language, including Bangla
 * and Banglish, intact. The operation is idempotent for its own placeholder.
 */
export function redactSensitiveText(value: string): string {
  if (typeof value !== "string" || value.length === 0) return value;
  let out = value;
  out = out.replace(PRIVATE_KEY_BLOCK, REDACTED_SECRET);
  out = out.replace(HEADER_SECRET, "$1$2[redacted]");
  out = out.replace(CREDENTIAL_SCHEME, "$1$2[redacted]");
  out = out.replace(URL_CREDENTIALS, "$1$2:[redacted]@");
  out = redactJsonWebTokens(out);
  for (const shape of KNOWN_SECRET_SHAPES) out = out.replace(shape, REDACTED_SECRET);
  out = out.replace(QUOTED_SECRET_FIELD, "$1$2$1$3$4[redacted]$4");
  out = out.replace(BARE_SECRET_FIELD, "$1$2[redacted]");
  out = out.replace(RECOVERY_CODE_FIELD, "$1$2[redacted]");
  out = out.replace(OTP_FIELD, "$1$2[redacted]");
  return out;
}

/** Recursively redact values before an MCP/tool response crosses a trust boundary. */
export function redactSensitiveValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return redactSensitiveText(value);
  if (value === null || typeof value !== "object") return value;
  // Never pass an unexamined object through at the recursion limit.
  if (depth > 8) return REDACTED_SECRET;
  if (Array.isArray(value)) return value.slice(0, 100).map((entry) => redactSensitiveValue(entry, depth + 1));
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, 200)) {
    output[key] = new RegExp(`^(?:${SENSITIVE_FIELD})$`, "i").test(key)
      ? REDACTED_SECRET
      : redactSensitiveValue(entry, depth + 1);
  }
  return output;
}

/** Whether a string contained a value that this sanitizer removed. */
export function containsSensitiveText(value: string): boolean {
  return redactSensitiveText(value) !== value;
}
