#!/usr/bin/env node
/**
 * Environment sanity check (`npm run env:check` — Finding 16).
 *
 * - Matches `src/lib/load-env.ts` & `server.js` precedence exactly:
 *   process.env > .env.config.local > .env.config > legacy .env.local > .env
 *   (no `$` variable expansion).
 * - Never prints secret values — only presence, byte-length compliance, and
 *   provider alignment (`DATABASE_PROVIDER` vs `DATABASE_URL`).
 * - Enforces strict production requirements (`NODE_ENV=production`) for
 *   `DATABASE_URL` (absolute `file:/...` or `mysql://...`), `JWT_SECRET`,
 *   `SESSION_SECRET`, `CRON_SECRET`, `INTEGRATION_ENCRYPTION_KEY`, and
 *   `INTERNAL_SERVICE_SECRET`.
 */
import fs from "node:fs";
import path from "node:path";
import { parse } from "dotenv";

const CANONICAL_FILES = [".env.config.local", ".env.config"];
const LEGACY_FILES = [".env.local", ".env"];

const cwd = process.cwd();
const hasCanonical = CANONICAL_FILES.some((f) => fs.existsSync(path.resolve(cwd, f)));
const filesToLoad = hasCanonical ? CANONICAL_FILES : [...CANONICAL_FILES, ...LEGACY_FILES];
const loadedSources = [];

for (const file of filesToLoad) {
  const full = path.resolve(cwd, file);
  if (!fs.existsSync(full)) continue;
  const parsed = parse(fs.readFileSync(full, "utf8"));
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
  loadedSources.push(file);
}

const isProd = process.env.NODE_ENV === "production";
let failures = 0;

function checkVar(name, { required, minBytes = 0, fallbackNames = [] }) {
  let raw = process.env[name];
  let resolvedVia = name;
  if (!raw || !raw.trim()) {
    for (const alt of fallbackNames) {
      if (process.env[alt] && process.env[alt].trim()) {
        raw = process.env[alt];
        resolvedVia = `${name} (via ${alt})`;
        break;
      }
    }
  }
  const present = Boolean(raw && raw.trim());
  const byteLen = present ? Buffer.byteLength(raw.trim(), "utf8") : 0;
  const entropyOk = !present || minBytes === 0 || byteLen >= minBytes;

  if (!present && required) {
    failures++;
    console.log(`  ✗ ${name.padEnd(28)} MISSING (required)`);
    return;
  }
  if (present && !entropyOk) {
    if (required || isProd) {
      failures++;
      console.log(`  ✗ ${resolvedVia.padEnd(28)} TOO SHORT (< ${minBytes} bytes)`);
    } else {
      console.log(`  ! ${resolvedVia.padEnd(28)} weak (< ${minBytes} bytes; allowed only in dev)`);
    }
    return;
  }
  console.log(`  ${present ? "✓" : "-"} ${resolvedVia.padEnd(28)} ${present ? "set" : "not configured"}`);
}

console.log(`\n[env:check] NODE_ENV=${process.env.NODE_ENV ?? "(unset)"}  mode=${isProd ? "production" : "development"}\n`);

console.log("Core & Security Secrets:");
checkVar("DATABASE_URL", { required: isProd });
checkVar("JWT_SECRET", { required: true, minBytes: 32, fallbackNames: ["AUTH_SECRET"] });
checkVar("SESSION_SECRET", { required: isProd, minBytes: 32 });
checkVar("CRON_SECRET", { required: isProd, minBytes: 32 });
checkVar("INTEGRATION_ENCRYPTION_KEY", { required: isProd, minBytes: 32 });
checkVar("MFA_ENCRYPTION_KEY", { required: isProd, minBytes: 32 });
checkVar("INTERNAL_SERVICE_SECRET", { required: isProd, minBytes: 32 });

console.log("\nApplication & Provider Settings:");
checkVar("DATABASE_PROVIDER", { required: false });
checkVar("NEXT_PUBLIC_SITE_URL", { required: isProd });
checkVar("EMAIL_FROM", { required: false, fallbackNames: ["SMTP_FROM"] });
checkVar("OLLAMA_BASE_URL", { required: false });
checkVar("OLLAMA_MODEL", { required: false });

// Validate DATABASE_URL <-> DATABASE_PROVIDER alignment without printing URLs/credentials.
const dbUrl = (process.env.DATABASE_URL || "").trim();
const declaredProvider = (process.env.DATABASE_PROVIDER || "").trim().toLowerCase();
if (declaredProvider && declaredProvider !== "sqlite" && declaredProvider !== "mysql") {
  console.log(`\n  ✗ DATABASE_PROVIDER must be "sqlite" or "mysql".`);
  failures++;
}
if (dbUrl) {
  if (dbUrl.startsWith("file:")) {
    const filePart = dbUrl.slice(5);
    if (isProd && !path.isAbsolute(filePart)) {
      console.log("\n  ✗ DATABASE_URL in production SQLite mode must be an absolute path (file:/...).");
      failures++;
    }
    if (declaredProvider === "mysql") {
      console.log("\n  ✗ DATABASE_URL (SQLite) conflicts with DATABASE_PROVIDER=mysql.");
      failures++;
    }
  } else if (dbUrl.startsWith("mysql://")) {
    if (declaredProvider === "sqlite") {
      console.log("\n  ✗ DATABASE_URL (MySQL) conflicts with DATABASE_PROVIDER=sqlite.");
      failures++;
    }
  } else if (!dbUrl.startsWith("libsql:") && !dbUrl.startsWith("http:") && !dbUrl.startsWith("https:")) {
    console.log("\n  ✗ DATABASE_URL uses an unsupported protocol.");
    failures++;
  }
}

console.log(
  `\nConfig source(s): ${loadedSources.length ? loadedSources.join(", ") : "(process environment only)"}`,
);

if (failures > 0) {
  console.error(`\n[env:check] ${failures} problem(s) found.\n`);
  process.exit(1);
}
console.log("\n[env:check] OK\n");
