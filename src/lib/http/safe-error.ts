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
 */
import { randomUUID } from "node:crypto";
import { getRequestId } from "@/lib/request-context";

export function serverErrorId(error: unknown, context: string): string {
  // Prefer the request id so the failure joins the rest of that request's log
  // lines; fall back to a fresh id when the route is not request-scoped.
  const errorId = getRequestId() ?? randomUUID();
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(`[${context}] errorId=${errorId}`, detail);
  return errorId;
}

/** Generic client-facing text for an unexpected failure. */
export const INTERNAL_ERROR_MESSAGE = "Internal error.";
