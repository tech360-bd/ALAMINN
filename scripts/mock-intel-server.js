#!/usr/bin/env node
/** Local mock of alaminn.info's 21 verified routes for the E2E harness. No network egress. */
"use strict";
const http = require("http");

const PORT = parseInt(process.env.MOCK_PORT || "4312", 10);
const MODE = process.env.MOCK_MODE || "normal"; // normal | missing
const MISSING = process.env.MOCK_MISSING_PATH || "/admin/crm";

const ADMIN_PAGES = [
  "/admin", "/admin/higher-study", "/admin/higher-study/intelligence",
  "/admin/higher-study/monitoring", "/admin/higher-study/universities", "/admin/higher-study/courses",
  "/admin/automation", "/admin/crm", "/higher-study/course-finder",
];
const CRON = ["/api/cron/university-intelligence", "/api/cron/higher-study-monitor"];
const INTEL_API = [
  "/api/v1/higher-study/admin/intelligence", "/api/v1/higher-study/admin/intelligence/sources",
  "/api/v1/higher-study/admin/intelligence/evidence", "/api/v1/higher-study/admin/intelligence/conflicts",
  "/api/v1/higher-study/admin/intelligence/duplicates", "/api/v1/higher-study/admin/intelligence/jobs",
  "/api/v1/higher-study/admin/intelligence/tasks", "/api/v1/higher-study/admin/intelligence/export",
];

http.createServer((req, res) => {
  const p = (req.url || "/").split("?")[0];
  if (MODE === "missing" && p === MISSING) {
    res.writeHead(404, { "content-type": "text/plain" });
    return res.end(`injected 404 for ${p}`);
  }
  if (p === "/") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<html>mock homepage</html>"); }
  if (p === "/api/health") { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"status":"ok","mock":true}'); }
  if (p === "/admin") { res.writeHead(307, { location: "/admin/login" }); return res.end(); }
  if (ADMIN_PAGES.includes(p)) { res.writeHead(200, { "content-type": "text/html" }); return res.end("<html>mock admin page</html>"); }
  if (CRON.includes(p) || INTEL_API.includes(p)) { res.writeHead(401, { "content-type": "application/json" }); return res.end('{"error":"unauthorized"}'); }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("mock: no route");
}).listen(PORT, "127.0.0.1", () => console.log(`MOCK_READY ${PORT}`));
