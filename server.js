/**
 * server.js — Production entry point (cPanel Node.js App + VPS).
 * ----------------------------------------------------------------------------
 * This file is the "Application startup file" for cPanel's "Setup Node.js App"
 * UI and also works as a plain `node server.js` entry on a VPS.
 *
 * It does:
 *   1. Loads environment configuration with the SAME precedence as the
 *      Next.js app (src/lib/load-env.ts): process env > .env.config.local >
 *      .env.config > legacy .env.local/.env fallback. Uses dotenv.parse in
 *      no-expansion mode so `$` in secrets is preserved byte-for-byte.
 *   2. Ensures NODE_ENV=production is set.
 *   3. Validates that the standalone build exists.
 *   4. Installs graceful shutdown handlers (SIGTERM, SIGINT) for clean exits
 *      under systemd / PM2 / Docker / cPanel Passenger.
 *   5. Boots the Next.js standalone server at `.next/standalone/server.js`.
 *
 * Canonical env file: .env.config (see .env.config.example).
 * Legacy .env is supported only as a fallback with a deprecation warning.
 *
 * cPanel setup:
 *   Application root:          /home/<user>/alaminn.info
 *   Application startup file:  server.js
 *   .env.config location:      /home/<user>/alaminn.info/.env.config  (secure)
 *
 * VPS / standalone:
 *   NODE_ENV=production node server.js
 */
"use strict";

process.env.NODE_ENV = process.env.NODE_ENV || "production";

const path = require("path");
const fs = require("fs");
const {
  assessSecretStrength,
  findSecretReuse,
  hasDatabaseUrlPlaceholder,
  isPlaceholderValue,
} = require("./scripts/secret-validation.cjs");

// dotenv is optional in minimal container images where Next's standalone
// output does not trace it; there, orchestrator-supplied env vars (docker -e,
// systemd Environment=, PM2 env) make env-file parsing unnecessary. On
// bare-metal installs dotenv is a regular dependency and .env.config loads.
let dotenvParse = null;
try {
  dotenvParse = require("dotenv").parse;
} catch {
  console.warn(
    "[alaminn.info] dotenv module unavailable; skipping env-file parsing " +
      "(relying on orchestrator-supplied environment variables)."
  );
}

// ── 1. Load env with canonical precedence (no $ expansion) ──────────────────
const CANONICAL_FILES = [".env.config.local", ".env.config"];
const LEGACY_FILES = [".env.local", ".env"];
const canonicalPresent = CANONICAL_FILES.some((file) =>
  fs.existsSync(path.join(__dirname, file))
);
const envFiles = canonicalPresent
  ? CANONICAL_FILES
  : [...CANONICAL_FILES, ...LEGACY_FILES];
const legacyLoaded = [];

if (dotenvParse) {
  for (const file of envFiles) {
    const envPath = path.join(__dirname, file);
    if (!fs.existsSync(envPath)) continue;
    try {
      const parsed = dotenvParse(fs.readFileSync(envPath));
      for (const [key, value] of Object.entries(parsed)) {
        if (process.env[key] === undefined) process.env[key] = value;
      }
      if (LEGACY_FILES.includes(file)) legacyLoaded.push(file);
    } catch (err) {
      console.warn(
        `[alaminn.info] could not read ${file}:`,
        err && err.message ? err.message : err
      );
    }
  }
}

if (legacyLoaded.length > 0) {
  console.warn(
    `[alaminn.info] DEPRECATED: loaded legacy env file(s): ${legacyLoaded.join(", ")}. ` +
      "Migrate to .env.config / .env.config.local (no $ expansion)."
  );
}

// ── 1b. Production runtime configuration validation (fail fast, no secrets) ─
function validateRuntimeEnv() {
  if (process.env.NODE_ENV !== "production") return;
  const errors = [];
  const warnings = [];

  const jwt = (process.env.JWT_SECRET || process.env.AUTH_SECRET || "").trim();
  const jwtCheck = assessSecretStrength(jwt, { minBytes: 32, checkEntropy: true });
  if (!jwtCheck.ok) {
    errors.push(
      `JWT_SECRET (or AUTH_SECRET): ${jwtCheck.reason} — must be a unique random value of at least 32 bytes.`
    );
  }

  const optionalSecrets = [
    {
      name: "SESSION_SECRET",
      missingWarn: "SESSION_SECRET is not set; staff session routes will fail closed in production.",
    },
    {
      name: "CRON_SECRET",
      missingWarn: "CRON_SECRET is not set; scheduled cron endpoints will reject requests.",
    },
    {
      name: "MFA_ENCRYPTION_KEY",
      missingWarn: "MFA_ENCRYPTION_KEY is not set; privileged MFA enrollment/rotation will fail closed in production.",
    },
    {
      name: "INTEGRATION_ENCRYPTION_KEY",
      missingWarn: "INTEGRATION_ENCRYPTION_KEY is not set; integration credential encryption may fail closed.",
    },
    {
      name: "INTERNAL_SERVICE_SECRET",
      missingWarn: "INTERNAL_SERVICE_SECRET is not set; internal mini-service routes will reject requests.",
    },
  ];

  for (const spec of optionalSecrets) {
    const val = (process.env[spec.name] || "").trim();
    if (!val) {
      warnings.push(spec.missingWarn);
      continue;
    }
    const check = assessSecretStrength(val, { minBytes: 32, checkEntropy: true });
    if (!check.ok) {
      errors.push(`${spec.name}: ${check.reason} (when provided in production).`);
    }
  }

  const prevMfaKey = (process.env.MFA_ENCRYPTION_KEY_PREVIOUS || "").trim();
  if (prevMfaKey) {
    const prevCheck = assessSecretStrength(prevMfaKey, { minBytes: 32, checkEntropy: true });
    if (!prevCheck.ok) {
      errors.push(`MFA_ENCRYPTION_KEY_PREVIOUS: ${prevCheck.reason} (when provided in production).`);
    }
  }

  for (const { names } of findSecretReuse(process.env)) {
    errors.push(
      `Secret reuse detected: ${names.join(" and ")} share the same value. Generate distinct 32-byte secrets per domain.`
    );
  }

  const primaryEmailFrom = (process.env.EMAIL_FROM || "").trim();
  const legacySmtpFrom = (process.env.SMTP_FROM || "").trim();
  const emailFrom = primaryEmailFrom || legacySmtpFrom;
  if (!emailFrom) {
    errors.push(
      "EMAIL_FROM is required in production (set EMAIL_FROM; SMTP_FROM is accepted only as a deprecated fallback)."
    );
  } else if (isPlaceholderValue(emailFrom)) {
    errors.push("EMAIL_FROM must not use a template placeholder value.");
  } else if (!primaryEmailFrom && legacySmtpFrom) {
    warnings.push("SMTP_FROM is deprecated in production; migrate to EMAIL_FROM.");
  }

  const dbUrl = (process.env.DATABASE_URL || "").trim();
  const explicitProvider = (process.env.DATABASE_PROVIDER || "").trim().toLowerCase();
  if (!dbUrl) {
    errors.push("DATABASE_URL is required in production (absolute file:/... path or mysql://...).");
  } else if (hasDatabaseUrlPlaceholder(dbUrl)) {
    errors.push("DATABASE_URL contains an unreplaced template placeholder.");
  } else if (dbUrl.startsWith("file:") && !path.isAbsolute(dbUrl.slice(5))) {
    errors.push("DATABASE_URL with SQLite in production must use an absolute file:/... path.");
  } else {
    const isMysql = /^mysqls?:\/\//i.test(dbUrl);
    const isSqlite = dbUrl.startsWith("file:");
    const urlProvider = isMysql ? "mysql" : isSqlite ? "sqlite" : null;
    if (!urlProvider) {
      errors.push("DATABASE_URL must use file:/... (SQLite) or mysql://... (MySQL/MariaDB).");
    } else {
      if (explicitProvider && explicitProvider !== urlProvider) {
        errors.push(
          `DATABASE_PROVIDER="${explicitProvider}" conflicts with DATABASE_URL scheme ("${urlProvider}").`
        );
      }
      if (isMysql) {
        try {
          const parsedDb = new URL(dbUrl);
          if (parsedDb.search || parsedDb.hash) {
            errors.push(
              "DATABASE_URL (MySQL) must not include URL query/hash options; configure DATABASE_SSL / MYSQL_SSL_CA / DATABASE_POOL_LIMIT instead."
            );
          }
        } catch {
          errors.push("DATABASE_URL (MySQL) is not a valid URL.");
        }
      }
      const schemaCandidates = [
        path.join(__dirname, "node_modules", ".prisma", "client", "schema.prisma"),
        path.join(__dirname, ".next", "standalone", "node_modules", ".prisma", "client", "schema.prisma"),
      ];
      const clientSchemaPath = schemaCandidates.find((p) => fs.existsSync(p));
      if (clientSchemaPath) {
        try {
          const head = fs.readFileSync(clientSchemaPath, "utf8").slice(0, 1024);
          const match = head.match(/datasource\s+db\s*\{[\s\S]*?provider\s*=\s*"(sqlite|mysql)"/);
          if (match && match[1] !== urlProvider) {
            errors.push(
              `Generated Prisma client targets "${match[1]}" (${path.relative(__dirname, clientSchemaPath)}) ` +
                `but DATABASE_URL requires "${urlProvider}". Rebuild with DATABASE_PROVIDER=${urlProvider}.`
            );
          }
        } catch {
          // ignore unreadable schema metadata
        }
      }
    }
  }

  for (const w of warnings) console.warn(`[alaminn.info] CONFIG WARNING: ${w}`);
  if (errors.length > 0) {
    for (const e of errors) console.error(`[alaminn.info] CONFIG ERROR: ${e}`);
    console.error(
      "[alaminn.info] Refusing to start with unsafe production configuration. " +
        "Set required secrets in .env.config or deployment environment."
    );
    process.exit(1);
  }
}
validateRuntimeEnv();

// ── 2. Locate the Next.js standalone server ────────────────────────────────
const standaloneCandidates = [
  path.join(__dirname, "server.standalone.js"), // Docker runtime wrapper layout
  path.join(__dirname, ".next", "standalone", "server.js"), // local/VPS standalone build
];
const standalonePath = standaloneCandidates.find((p) => fs.existsSync(p));

if (!standalonePath) {
  console.error(
    "[alaminn.info] FATAL: Next.js standalone server not found. Checked:\n" +
      standaloneCandidates.map((p) => `  - ${p}`).join("\n") +
      "\nRun `npm install` then `npm run build` before starting the app."
  );
  process.exit(1);
}

// ── 3. Graceful shutdown handlers ──────────────────────────────────────────
// The standalone Next.js server registers its own signal handlers. We add a
// bounded safety-net exit so the process cannot hang forever if shutdown stalls.
// We intentionally do NOT force-exit immediately; the timeout is a last resort.
let shuttingDown = false;
function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[alaminn.info] Received ${signal}, shutting down gracefully...`);
  const timeout = setTimeout(() => {
    console.error("[alaminn.info] Forcing exit after graceful-shutdown timeout.");
    process.exit(1);
  }, 10000);
  // Allow the process to exit naturally if all handles close before timeout.
  if (typeof timeout.unref === "function") timeout.unref();
}
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// ── 4. Hand off to the Next.js standalone server ───────────────────────────
// Default bare-metal binds to loopback 127.0.0.1:3056 so the app is never
// exposed directly to the public internet unless explicitly overridden.
// Docker images explicitly set ENV HOSTNAME=0.0.0.0 PORT=3000 in Dockerfile
// and publish only to loopback (`-p 127.0.0.1:3056:3000`).
process.env.HOSTNAME = (process.env.HOSTNAME || "127.0.0.1").trim();
process.env.PORT = (process.env.PORT || "3056").trim();
if (
  process.env.NODE_ENV === "production" &&
  (process.env.HOSTNAME === "0.0.0.0" || process.env.HOSTNAME === "::") &&
  !fs.existsSync("/.dockerenv")
) {
  console.warn(
    `[alaminn.info] CONFIG WARNING: Binding to non-loopback ${process.env.HOSTNAME}:${process.env.PORT}. ` +
      "Ensure host firewall rules restrict direct public access and enable TRUST_PROXY only behind a trusted reverse proxy."
  );
}
require(standalonePath);
