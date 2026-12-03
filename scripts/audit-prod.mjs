#!/usr/bin/env node
/**
 * Production dependency audit with explicit, time-boxed exceptions.
 *
 * Replaces the bare `npm audit --omit=dev --audit-level=critical` gate so that:
 *   - High advisories are enforced too (the old gate only failed on Critical).
 *   - Every accepted advisory must be listed in security/audit-exceptions.json
 *     with an owner, risk statement, expiry date and removal criteria.
 *   - An exception without `approvedBy`, or past its `expiresOn` date, fails.
 *
 * Exit codes: 0 = clean (or only approved, unexpired exceptions), 1 = unresolved
 * or unapproved advisories, 2 = audit could not be executed.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = process.cwd();
const EXCEPTIONS_PATH = resolve(ROOT, "security/audit-exceptions.json");
const ENFORCED = new Set(["critical", "high"]);

function runAudit() {
  try {
    const out = execFileSync("npm", ["audit", "--omit=dev", "--json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
    return JSON.parse(out);
  } catch (err) {
    // npm audit exits non-zero when vulnerabilities exist; the JSON is on stdout.
    const stdout = typeof err.stdout === "string" ? err.stdout : String(err.stdout ?? "");
    if (stdout.trim().startsWith("{")) return JSON.parse(stdout);
    console.error("Failed to run `npm audit --omit=dev --json`:", err.message);
    process.exit(2);
  }
}

function advisoryIds(vuln) {
  return (vuln.via ?? [])
    .filter((entry) => typeof entry === "object" && entry !== null)
    .map((entry) => {
      const match = /GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}/i.exec(entry.url ?? "");
      return { id: match ? match[0] : null, title: entry.title, severity: entry.severity, range: entry.range };
    });
}

const audit = runAudit();
const vulnerabilities = Object.entries(audit.vulnerabilities ?? {});

let exceptions = [];
try {
  exceptions = JSON.parse(readFileSync(EXCEPTIONS_PATH, "utf8")).exceptions ?? [];
} catch (err) {
  console.error(`Unable to read ${EXCEPTIONS_PATH}: ${err.message}`);
  process.exit(2);
}
const exceptionById = new Map(exceptions.map((entry) => [entry.id, entry]));
const today = new Date().toISOString().slice(0, 10);

const unresolved = [];
const accepted = [];
const usedExceptionIds = new Set();

for (const [name, vuln] of vulnerabilities) {
  const severity = String(vuln.severity ?? "").toLowerCase();
  const ids = advisoryIds(vuln);
  for (const advisory of ids) {
    if (!ENFORCED.has(severity)) continue;
    const exception = advisory.id ? exceptionById.get(advisory.id) : undefined;
    if (!exception) {
      unresolved.push({ name, severity, id: advisory.id ?? "unknown", title: advisory.title });
      continue;
    }
    usedExceptionIds.add(exception.id);
    if (!exception.approvedBy) {
      unresolved.push({
        name,
        severity,
        id: exception.id,
        title: advisory.title,
        reason: "exception is documented but NOT approved (approvedBy is null)",
      });
      continue;
    }
    if (exception.expiresOn && exception.expiresOn < today) {
      unresolved.push({
        name,
        severity,
        id: exception.id,
        title: advisory.title,
        reason: `exception expired on ${exception.expiresOn}`,
      });
      continue;
    }
    accepted.push({ name, severity, id: exception.id, title: advisory.title, expiresOn: exception.expiresOn });
  }
}

for (const entry of exceptions) {
  if (!usedExceptionIds.has(entry.id)) {
    console.warn(`[audit] stale exception ${entry.id}: advisory no longer reported — remove it from security/audit-exceptions.json.`);
  }
}

const counts = audit.metadata?.vulnerabilities ?? {};
console.log(
  `[audit] production tree: ${counts.critical ?? 0} critical, ${counts.high ?? 0} high, ${counts.moderate ?? 0} moderate, ${counts.low ?? 0} low`,
);

for (const item of accepted) {
  console.log(`[audit] ACCEPTED  ${item.severity.toUpperCase()} ${item.id} (${item.name}) — approved, expires ${item.expiresOn}`);
}
for (const item of unresolved) {
  console.error(
    `[audit] UNRESOLVED ${item.severity.toUpperCase()} ${item.id} (${item.name}): ${item.title}${item.reason ? ` — ${item.reason}` : ""}`,
  );
}

if (unresolved.length > 0) {
  console.error(
    "[audit] FAIL — unresolved Critical/High advisories in the production dependency tree. " +
      "Remediate the dependency, or add a documented exception to security/audit-exceptions.json with owner, risk, expiry and an approver.",
  );
  process.exit(1);
}
console.log("[audit] PASS — no unresolved Critical/High advisories in the production dependency tree.");
