#!/usr/bin/env node
/**
 * Environment sanity check (`npm run env:check` — Finding 16 / Phase 2).
 *
 * - Matches `src/lib/load-env.ts`, `server.js`, and `prisma.release.config.mjs`
 *   precedence exactly:
 *     process.env > .env.config.local > .env.config > legacy .env.local > .env
 *   (no `$` variable expansion; legacy files are ignored when canonical files exist).
 * - Never prints secret values — only presence, byte-length compliance,
 *   placeholder/entropy rejection, cross-domain reuse, and provider alignment.
 * - Enforces strict production requirements (`NODE_ENV=production`) for
 *   `DATABASE_URL` (absolute `file:/...` or `mysql://...`), `JWT_SECRET`
 *   (or `AUTH_SECRET`), `SESSION_SECRET`, `CRON_SECRET`,
 *   `INTEGRATION_ENCRYPTION_KEY`, `MFA_ENCRYPTION_KEY`,
 *   `INTERNAL_SERVICE_SECRET`, `NEXT_PUBLIC_SITE_URL`, and `EMAIL_FROM`
 *   (with `SMTP_FROM` accepted as a deprecated fallback).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { parse } from "dotenv";

const require = createRequire(import.meta.url);
const {
  assessSecretStrength,
  findSecretReuse,
  hasDatabaseUrlPlaceholder,
  isPlaceholderValue,
} = require("./secret-validation.cjs");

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
let warnings = 0;

function checkVar(
  name,
  { required, minBytes = 0, fallbackNames = [], isSecret = false, deprecatedFallback = false },
) {
  let raw = process.env[name];
  let resolvedVia = name;
  let usedFallback = null;
  if (!raw || !raw.trim()) {
    for (const alt of fallbackNames) {
      if (process.env[alt] && process.env[alt].trim()) {
        raw = process.env[alt];
        resolvedVia = `${name} (via ${alt})`;
        usedFallback = alt;
        break;
      }
    }
  }
  const present = Boolean(raw && raw.trim());

  if (!present) {
    if (required) {
      failures++;
      console.log(`  ✗ ${name.padEnd(28)} MISSING (required)`);
    } else {
      console.log(`  - ${name.padEnd(28)} not configured`);
    }
    return;
  }

  if (isSecret) {
    const assessment = assessSecretStrength(raw, { minBytes, checkEntropy: isProd });
    if (!assessment.ok) {
      if (isProd || (required && assessment.code === "TOO_SHORT")) {
        failures++;
        console.log(`  ✗ ${resolvedVia.padEnd(28)} ${assessment.reason}`);
      } else {
        warnings++;
        console.log(`  ! ${resolvedVia.padEnd(28)} ${assessment.reason} (allowed only in dev)`);
      }
      return;
    }
  } else if (isProd && isPlaceholderValue(raw)) {
    failures++;
    console.log(`  ✗ ${resolvedVia.padEnd(28)} PLACEHOLDER/TEMPLATE value rejected`);
    return;
  }

  if (usedFallback && deprecatedFallback) {
    warnings++;
    console.log(
      `  ! ${resolvedVia.padEnd(28)} set (DEPRECATED: migrate ${usedFallback} to ${name})`,
    );
    return;
  }
  console.log(`  ✓ ${resolvedVia.padEnd(28)} set`);
}

console.log(
  `\n[env:check] NODE_ENV=${process.env.NODE_ENV ?? "(unset)"}  mode=${isProd ? "production" : "development"}\n`,
);

console.log("Core & Security Secrets:");
checkVar("DATABASE_URL", { required: isProd });
checkVar("JWT_SECRET", { required: true, minBytes: 32, fallbackNames: ["AUTH_SECRET"], isSecret: true });
checkVar("SESSION_SECRET", { required: isProd, minBytes: 32, isSecret: true });
checkVar("CRON_SECRET", { required: isProd, minBytes: 32, isSecret: true });
checkVar("INTEGRATION_ENCRYPTION_KEY", { required: isProd, minBytes: 32, isSecret: true });
checkVar("MFA_ENCRYPTION_KEY", { required: isProd, minBytes: 32, isSecret: true });
checkVar("INTERNAL_SERVICE_SECRET", { required: isProd, minBytes: 32, isSecret: true });

if (process.env.MFA_ENCRYPTION_KEY_PREVIOUS?.trim()) {
  checkVar("MFA_ENCRYPTION_KEY_PREVIOUS", { required: false, minBytes: 32, isSecret: true });
  if (
    process.env.MFA_ENCRYPTION_KEY?.trim() &&
    process.env.MFA_ENCRYPTION_KEY_PREVIOUS.trim() === process.env.MFA_ENCRYPTION_KEY.trim()
  ) {
    warnings++;
    console.log("  ! MFA_ENCRYPTION_KEY_PREVIOUS  matches MFA_ENCRYPTION_KEY (remove after rotation)");
  }
}

if (isProd) {
  const reuseCollisions = findSecretReuse(process.env);
  for (const { names } of reuseCollisions) {
    failures++;
    console.log(
      `  ✗ ${"SECRET_REUSE".padEnd(28)} ${names.join(" and ")} share the same value (must be distinct)`,
    );
  }
}

console.log("\nApplication & Provider Settings:");
checkVar("DATABASE_PROVIDER", { required: false });
checkVar("NEXT_PUBLIC_SITE_URL", { required: isProd });
checkVar("EMAIL_FROM", {
  required: isProd,
  fallbackNames: ["SMTP_FROM"],
  deprecatedFallback: true,
});
checkVar("OLLAMA_BASE_URL", { required: false });
checkVar("OLLAMA_MODEL", { required: false });

if (isProd) {
  const trustProxy = (process.env.TRUST_PROXY || "").trim().toLowerCase();
  const bindHost = (process.env.HOSTNAME || "127.0.0.1").trim();
  if (trustProxy === "true" || trustProxy === "1" || trustProxy === "yes") {
    console.log(
      `  ! ${"TRUST_PROXY".padEnd(28)} enabled (ensure app is reachable ONLY via a proxy overwriting X-Real-IP)`,
    );
  } else {
    console.log(`  ✓ ${"TRUST_PROXY".padEnd(28)} disabled (safe default)`);
  }
  if (bindHost === "0.0.0.0" || bindHost === "::") {
    warnings++;
    console.log(
      `  ! ${"HOSTNAME".padEnd(28)} non-loopback bind (${bindHost}); ensure firewall blocks direct public access`,
    );
  }
  for (const bootstrapVar of ["ADMIN_PASSWORD", "ADMIN_BOOTSTRAP_PASSWORD"]) {
    if (process.env[bootstrapVar] && isPlaceholderValue(process.env[bootstrapVar])) {
      warnings++;
      console.log(
        `  ! ${bootstrapVar.padEnd(28)} placeholder value present (replace before seeding or remove afterward)`,
      );
    }
  }
}

// Validate DATABASE_URL <-> DATABASE_PROVIDER alignment without printing URLs/credentials.
const dbUrl = (process.env.DATABASE_URL || "").trim();
const declaredProvider = (process.env.DATABASE_PROVIDER || "").trim().toLowerCase();
if (declaredProvider && declaredProvider !== "sqlite" && declaredProvider !== "mysql") {
  console.log(`\n  ✗ DATABASE_PROVIDER must be "sqlite" or "mysql".`);
  failures++;
}
if (dbUrl) {
  if (isProd && hasDatabaseUrlPlaceholder(dbUrl)) {
    console.log("\n  ✗ DATABASE_URL contains an unreplaced template placeholder.");
    failures++;
  }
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
    try {
      const parsedDb = new URL(dbUrl);
      if (parsedDb.search || parsedDb.hash) {
        console.log(
          "\n  ✗ DATABASE_URL (MySQL) must not include URL query/hash options; use DATABASE_SSL / MYSQL_SSL_CA / DATABASE_POOL_LIMIT env vars.",
        );
        failures++;
      }
      if (!parsedDb.username || parsedDb.pathname.length < 2) {
        console.log("\n  ✗ DATABASE_URL (MySQL) requires an explicit username and database name.");
        failures++;
      }
    } catch {
      console.log("\n  ✗ DATABASE_URL (MySQL) is not a valid URL.");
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
  console.error(`\n[env:check] ${failures} problem(s) found (${warnings} warning(s)).\n`);
  process.exit(1);
}
console.log(`\n[env:check] OK${warnings > 0 ? ` (${warnings} warning(s))` : ""}\n`);
