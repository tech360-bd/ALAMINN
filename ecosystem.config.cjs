/**
 * Canonical PM2 Ecosystem Configuration — ALAMINN.INFO
 * ----------------------------------------------------
 * Single canonical PM2 process contract shared by local VPS runs,
 * versioned releases (`/home/<user>/alaminn/current`), and `deploy.yml`:
 *   - Canonical PM2 app name: `alaminn` (override via `PM2_APP_NAME`)
 *   - Canonical port:         `3056` (override via `PORT` in `.env.config`)
 *   - Canonical entry script: `server.js` (runtime wrapper validating env &
 *                             handing off to `.next/standalone/server.js` or
 *                             `server.standalone.js`)
 *   - Parses `.env.config` (and fallback `.env`) byte-for-byte with NO `$`
 *     variable expansion so secrets containing `$` are preserved intact.
 */
const fs = require("node:fs");
const path = require("node:path");

function parseEnvLiteral(file) {
  const out = {};
  const text = fs.readFileSync(file, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

const appRoot = process.env.ALAMINN_APP_CWD || __dirname;
const candidates = [".env.config.local", ".env.config", ".env"];
const fileEnv = {};
for (const candidate of candidates) {
  const full = path.join(appRoot, candidate);
  if (!fs.existsSync(full)) continue;
  for (const [k, v] of Object.entries(parseEnvLiteral(full))) {
    if (fileEnv[k] === undefined) fileEnv[k] = v;
  }
  if (candidate === ".env.config") break;
}

const inherited = {};
for (const [key, value] of Object.entries(fileEnv)) {
  if (process.env[key] === undefined) inherited[key] = value;
}

const appName = process.env.PM2_APP_NAME || inherited.PM2_APP_NAME || "alaminn";
const port = Number(process.env.PORT || inherited.PORT || 3056);
const logDir = process.env.ALAMINN_LOG_DIR || path.join(appRoot, "storage", "logs");

module.exports = {
  apps: [
    {
      name: appName,
      script: "server.js",
      cwd: appRoot,
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_restarts: 10,
      min_uptime: "10s",
      restart_delay: 5000,
      max_memory_restart: "768M",
      kill_timeout: 10000,
      listen_timeout: 10000,
      wait_ready: false,
      env: {
        ...inherited,
        NODE_ENV: "production",
        PORT: port,
        HOSTNAME: "0.0.0.0",
      },
      error_file: path.join(logDir, "pm2-error.log"),
      out_file: path.join(logDir, "pm2-out.log"),
      merge_logs: true,
      time: true,
    },
  ],
};
