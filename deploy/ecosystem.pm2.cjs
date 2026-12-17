/**
 * deploy/ecosystem.pm2.cjs — Re-exports the single canonical PM2 contract
 * (`ecosystem.config.cjs`) pinned to the production release symlink
 * (`/home/${DEPLOY_USER:-alamin}/alaminn/current`, app `alaminn-info`, port `3056`)
 * so `deploy/` and repo-root PM2 configurations can never drift.
 */
const fs = require("node:fs");
const path = require("node:path");

const defaultReleaseDir = "/home/alamin/alaminn/current";
if (!process.env.ALAMINN_APP_CWD && fs.existsSync(defaultReleaseDir)) {
  process.env.ALAMINN_APP_CWD = defaultReleaseDir;
}
if (!process.env.ALAMINN_LOG_DIR && fs.existsSync("/home/alamin/alaminn")) {
  process.env.ALAMINN_LOG_DIR = "/home/alamin/alaminn/logs";
}

module.exports = require(path.resolve(__dirname, "..", "ecosystem.config.cjs"));
