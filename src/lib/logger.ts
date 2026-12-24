/**
 * Structured logger — JSON in production, pretty-printed in development.
 * ---------------------------------------------------------------------
 * Every log line includes:
 *   - `timestamp`  ISO 8601 UTC
 *   - `level`      debug | info | warn | error
 *   - `message`    short event name (e.g. "inquiry.created")
 *   - `requestId`  current request ID (from AsyncLocalStorage, if any)
 *   - arbitrary metadata passed by the caller
 *
 * Usage:
 *   import { logger } from "@/lib/logger";
 *   logger.info("inquiry.created", { reference: "ALM-2026-XXX" });
 *   logger.error("db.write_failed", { error: err });
 *
 * Output:
 *   - Production: single-line JSON to stdout (errors to stderr) for log
 *     shippers like Datadog / Loki / CloudWatch.
 *   - Development: colored, human-readable line with optional meta JSON.
 *
 * Min level is controlled by the `LOG_LEVEL` env var
 * (debug|info|warn|error). Defaults to `info` in prod, `debug` in dev.
 */
import { getRequestId } from "./request-context";
import { safeLogText } from "./http/safe-error";

export type LogLevel = "debug" | "info" | "warn" | "error";

type LogMeta = Record<string, unknown>;

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

// ANSI styles for dev-only pretty output
const LEVEL_STYLE: Record<LogLevel, string> = {
  debug: "\x1b[90m", // gray
  info: "\x1b[36m", // cyan
  warn: "\x1b[33m", // yellow
  error: "\x1b[31m", // red
};
const RESET = "\x1b[0m";
const DIM = "\x1b[2m";
const UNDIM = "\x1b[22m";

const isProd = process.env.NODE_ENV === "production";

function minLevel(): LogLevel {
  const env = (process.env.LOG_LEVEL || "").toLowerCase();
  if (env in LEVEL_PRIORITY) return env as LogLevel;
  return isProd ? "info" : "debug";
}

function shouldEmit(level: LogLevel): boolean {
  return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[minLevel()];
}

const MAX_META_DEPTH = 6;
const MAX_META_ENTRIES = 100;
const MAX_META_STRING = 1024;
const MAX_STACK_CHARS = 4096;
const MAX_MESSAGE_CHARS = 2048;

/**
 * Key names whose leaf values must be replaced regardless of their shape.
 * `safeLogText` sees strings in isolation and cannot know the originating key.
 */
const SENSITIVE_KEY_RE =
  /(?:secret|password|passwd|token|api[-_]?key|access[-_]?key|auth(?:orization)?|credential|private[-_]?key|session|cookie|bearer|signature|signing|dsn|connection[-_]?string|database[-_]?url|db[-_]?url|redis[-_]?url|totp|recovery[-_]?code)/i;

/**
 * Make a value JSON-serialisable AND safe to write on one log line.
 * Every string key/value passes through `safeLogText` so secrets are redacted
 * and control characters / newlines cannot inject forged log lines. Depth,
 * breadth and length are bounded so hostile metadata cannot exhaust disk or
 * memory. Circular / uncloneable values fall back to their safe text form.
 */
function safeJson(value: unknown, depth = 0, forceRedact = false): unknown {
  if (forceRedact) return "[redacted]";
  if (value instanceof Error) {
    return {
      name: safeLogText(value.name, 200),
      message: safeLogText(value.message, MAX_META_STRING),
      ...(value.stack ? { stack: safeLogText(value.stack, MAX_STACK_CHARS) } : {}),
    };
  }
  if (typeof value === "string") return safeLogText(value, MAX_META_STRING);
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return Number.isFinite(value as number) || typeof value !== "number" ? value : String(value);
  }
  if (typeof value === "bigint") return safeLogText(value.toString(), 64);
  if (typeof value === "undefined" || typeof value === "function" || typeof value === "symbol") {
    return safeLogText(String(value), 200);
  }
  if (depth >= MAX_META_DEPTH) return "[truncated]";
  try {
    if (Array.isArray(value)) {
      return value.slice(0, MAX_META_ENTRIES).map((item) => safeJson(item, depth + 1));
    }
    const out: Record<string, unknown> = Object.create(null);
    let count = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (++count > MAX_META_ENTRIES) {
        out["[truncated]"] = true;
        break;
      }
      out[safeLogText(k, 120)] = safeJson(v, depth + 1, SENSITIVE_KEY_RE.test(k));
    }
    return out;
  } catch {
    return safeLogText(String(value), MAX_META_STRING);
  }
}

function emit(level: LogLevel, message: string, meta?: LogMeta): void {
  if (!shouldEmit(level)) return;

  const requestId = getRequestId();
  const timestamp = new Date().toISOString();
  const safeMessage = safeLogText(message, MAX_MESSAGE_CHARS);
  const safeRequestId = requestId ? safeLogText(requestId, 120) : null;

  // Null-prototype object: prevents `__proto__` keys in caller metadata from
  // mutating Object.prototype or silently disappearing when spread.
  const safeMeta: LogMeta = Object.create(null) as LogMeta;
  if (meta) {
    for (const [k, v] of Object.entries(meta)) {
      safeMeta[safeLogText(k, 120)] = safeJson(v, 0, SENSITIVE_KEY_RE.test(k));
    }
  }

  if (isProd) {
    // Production: single-line JSON for log aggregators (Datadog, Loki, etc.)
    const payload: Record<string, unknown> = {
      timestamp,
      level,
      message: safeMessage,
      ...safeMeta,
    };
    if (safeRequestId) payload.requestId = safeRequestId;
    const line = JSON.stringify(payload);
    // Route errors to stderr; everything else to stdout so log shippers
    // can split streams if desired.
    const stream = level === "error" ? process.stderr : process.stdout;
    stream.write(line + "\n");
  } else {
    // Development: human-readable colored line + pretty meta
    const color = LEVEL_STYLE[level];
    const rid = safeRequestId ? ` ${DIM}[${safeRequestId}]${UNDIM}` : "";
    const metaStr =
      Object.keys(safeMeta).length > 0
        ? " " + safeLogText(JSON.stringify(safeMeta))
        : "";
    process.stdout.write(
      `${color}[${level.toUpperCase()}]${RESET} ${timestamp}${rid} ${safeMessage}${metaStr}\n`
    );
  }
}

export const logger = {
  debug(message: string, meta?: LogMeta) {
    emit("debug", message, meta);
  },
  info(message: string, meta?: LogMeta) {
    emit("info", message, meta);
  },
  warn(message: string, meta?: LogMeta) {
    emit("warn", message, meta);
  },
  error(message: string, meta?: LogMeta) {
    emit("error", message, meta);
  },
};

export type Logger = typeof logger;
