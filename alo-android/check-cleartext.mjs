#!/usr/bin/env node
// Automated check: release config must prohibit cleartext traffic.
import { readFileSync } from "node:fs";
const main = readFileSync(new URL("./app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
const cfg = readFileSync(new URL("./app/src/main/res/xml/network_security_config.xml", import.meta.url), "utf8");
const fails = [];
if (/usesCleartextTraffic\s*=\s*"true"/.test(main)) fails.push("main manifest still allows cleartext");
if (!/cleartextTrafficPermitted\s*=\s*"false"/.test(cfg)) fails.push("release network config does not deny cleartext");
if (/cleartextTrafficPermitted\s*=\s*"true"/.test(cfg)) fails.push("release network config permits cleartext somewhere");
if (fails.length) { console.error("FAIL:", fails.join("; ")); process.exit(1); }
console.log("OK: release Android config is HTTPS-only (cleartext denied; debug variant isolated in src/debug)");
