/**
 * Safe server-error reporting.
 * ---------------------------
 * Exception text from Prisma, file systems, SMTP, HTTP clients and the
 * runtime routinely contains table and column names, file paths, host names
 * and sometimes row values. Returning it in an API response hands that
 * information to every caller, including anonymous ones.
 *
 * `serverErrorId()` is the single place that handles a server-side failure:
 * it logs the real error together with a correlation id and returns only
 * that id. Callers put the id in the response (`errors: [id]` or
 * `meta.errorId`) so support can find the exact log line, and nothing else
 * about the failure leaves the server.
 *
 * The log line is untrusted input too. It is written as one JSON object,
 * and the context and the error text go through `safeLogText` first, so
 * that a value which came from a request cannot forge a second log entry
 * and a password, token or cookie does not survive into the log.
 */
import { randomUUID } from "node:crypto";
import { getRequestId } from "@/lib/request-context";

/** Longest error text written to the log; the rest is reported as truncated. */
const MAX_DETAIL_CHARS = 8_192;
/** Longest context written to the log. */
const MAX_CONTEXT_CHARS = 200;
/** Longest text examined for secrets; anything beyond it is not logged. */
const MAX_EXAMINED_CHARS = 32_768;

/**
 * Characters that end a line, start one, or break a log parser: C0 and C1
 * controls, DEL, and the Unicode line and paragraph separators.
 */
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g;

/** Names whose value is a secret, longest first. */
const SENSITIVE_KEY =
  "(?:set-cookie|authorization|password|passwd|secret|token|cookie|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|session[_-]?id|csrf[_-]?token|auth|pwd|pass)";

/** `Cookie: …` and `Authorization: …` are redacted to the end of the line. */
const HEADER_VALUE = new RegExp(
  `((?:set-)?cookie|authorization)(?!\\w)(\\s*:\\s*)[^\\r\\n]*`,
  "gi",
);
/** `Bearer <token>` and `Basic <credentials>`. */
const CREDENTIAL_SCHEME =
  /(?<![A-Za-z0-9])(Bearer|Basic)(\s+)[A-Za-z0-9._~+/=-]{8,}/gi;
/** `scheme://user:password@host`. */
const URL_CREDENTIALS =
  /(?<![A-Za-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/)([^\s/:@]+):([^\s/@]+)@/gi;
/** Secrets that are recognisable without a name in front of them. */
const SECRET_SHAPES = [
  /gh[pousr]_[A-Za-z0-9]{20,256}/g, // GitHub token
  /github_pat_[A-Za-z0-9_]{20,255}/g, // GitHub fine-grained token
  /AKIA[0-9A-Z]{16}/g, // AWS access key id
  /(?<![A-Za-z0-9])ak_live_[A-Za-z0-9]{16,}/g, // ALAMINN API key
  /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{16,}/g, // Anthropic key
  /(?<![A-Za-z0-9])(?:sk|csk|xai|nvapi)[-_][A-Za-z0-9_-]{16,}/g, // OpenAI/Cerebras/xAI/NVIDIA-style keys
  /(?<![A-Za-z0-9])gsk_[A-Za-z0-9]{16,}/g, // Groq key
  /(?<![A-Za-z0-9])hf_[A-Za-z0-9]{16,}/g, // Hugging Face token
  /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{30,}/g, // Google API key
  /(?<![A-Za-z0-9])glpat-[A-Za-z0-9_-]{16,}/g, // GitLab token
  /(?<![A-Za-z0-9])xox[bpars]-[A-Za-z0-9-]{10,}/g, // Slack token
];

/**
 * Exact secret values registered at load time (provider API keys, inbound
 * API keys). Any occurrence is redacted even when its format is unknown, so
 * an upstream that echoes the caller's key back cannot place it in a log.
 * Bounded, and only values of a plausible secret length are kept.
 */
const REGISTERED_SECRET_LIMIT = 256;
const MIN_REGISTERED_SECRET_LENGTH = 12;
const registeredSecrets: string[] = [];

/** Register an exact secret value for log redaction. Safe to call repeatedly. */
export function registerSensitiveValue(value: string | null | undefined): void {
  const v = (value ?? "").trim();
  if (v.length < MIN_REGISTERED_SECRET_LENGTH || registeredSecrets.includes(v)) return;
  registeredSecrets.push(v);
  // Longest first so that a secret containing another is fully removed.
  registeredSecrets.sort((a, b) => b.length - a.length);
  if (registeredSecrets.length > REGISTERED_SECRET_LIMIT) registeredSecrets.length = REGISTERED_SECRET_LIMIT;
}

/** Test-only: forget registered values. */
export function clearRegisteredSensitiveValues(): void {
  registeredSecrets.length = 0;
}

function redactRegisteredValues(text: string): string {
  let out = text;
  for (const secret of registeredSecrets) {
    if (out.includes(secret)) out = out.split(secret).join("[redacted]");
  }
  return out;
}
/** `"password": "value"` and `'token'='value'`. */
const QUOTED_VALUE = new RegExp(
  `(["'])(${SENSITIVE_KEY})\\1(\\s*[:=]\\s*)(["'])(?:\\\\.|(?!\\4)[\\s\\S])*\\4`,
  "gi",
);
/** `password=value`, `token: value`. `[` is excluded so `[redacted]` is left alone. */
const BARE_VALUE = new RegExp(
  `(${SENSITIVE_KEY})(?![\\w-])(\\s*[:=]\\s*)([^"'\\s,;)}\\]\\[]+)`,
  "gi",
);

const BASE64URL = /[A-Za-z0-9_-]/;

/** Whether `text[start, end)` is at least eight base64url characters. */
function isSegment(text: string, start: number, end: number): boolean {
  if (end - start < 8) return false;
  for (let at = start; at < end; at++) {
    if (!BASE64URL.test(text[at])) return false;
  }
  return true;
}

/**
 * Replace JSON Web Tokens (`eyJ….….…`) with `[redacted]`. A plain scan
 * from one dot to the next: no regular expression to backtrack on, so a
 * long message cannot make it slow.
 */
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
    while (end < text.length && BASE64URL.test(text[end])) end++;
    if (
      isSegment(text, at, firstDot) &&
      isSegment(text, firstDot + 1, secondDot) &&
      isSegment(text, secondDot + 1, end)
    ) {
      out += `${text.slice(from, at)}[redacted]`;
      from = end;
      search = end;
    } else {
      search = at + 3;
    }
  }
  return out + text.slice(from);
}

/** Replace the value of every secret-looking name with `[redacted]`. */
function redact(text: string): string {
  let out = redactRegisteredValues(text);
  out = out.replace(HEADER_VALUE, "$1$2[redacted]");
  out = out.replace(CREDENTIAL_SCHEME, "$1$2[redacted]");
  out = out.replace(URL_CREDENTIALS, "$1$2:[redacted]@");
  out = redactJsonWebTokens(out);
  for (const shape of SECRET_SHAPES) out = out.replace(shape, "[redacted]");
  out = out.replace(QUOTED_VALUE, "$1$2$1$3$4[redacted]$4");
  out = out.replace(BARE_VALUE, "$1$2[redacted]");
  return out;
}

/**
 * Text that is safe to write on one log line: secrets replaced, control
 * characters turned into spaces, length bounded. Ordinary diagnostics pass
 * through unchanged.
 */
export function safeLogText(
  value: string,
  maxChars: number = MAX_DETAIL_CHARS,
): string {
  const examined = value.length > MAX_EXAMINED_CHARS ? value.slice(0, MAX_EXAMINED_CHARS) : value;
  const text = redact(examined).replace(CONTROL_CHARACTERS, " ");
  const dropped = value.length - examined.length;
  if (text.length > maxChars) {
    return `${text.slice(0, maxChars)}… [+${text.length - maxChars + dropped} chars]`;
  }
  return dropped > 0 ? `${text}… [+${dropped} chars]` : text;
}

export function serverErrorId(error: unknown, context: string): string {
  // Prefer the request id so the failure joins the rest of that request's log
  // lines; fall back to a fresh id when the route is not request-scoped.
  const errorId = getRequestId() ?? randomUUID();
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  // One JSON object on one line: machine-readable, and nothing in it can
  // start a line of its own.
  console.error(
    JSON.stringify({
      context: safeLogText(context, MAX_CONTEXT_CHARS),
      errorId,
      detail: safeLogText(detail),
    }),
  );
  return errorId;
}

/** Generic client-facing text for an unexpected failure. */
export const INTERNAL_ERROR_MESSAGE = "Internal error.";
