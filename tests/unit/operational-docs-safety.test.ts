import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const retiredOperationalGuides = [
  "docs/DEPLOY.md",
  "docs/deployment.md",
  "docs/backup-restore.md",
  "docs/disaster-recovery.md",
  "docs/ROLLBACK-GUIDE.md",
  "docs/DATABASE-MIGRATION-GUIDE.md",
  "docs/ALAMINN_DEPLOYMENT_RUNBOOK.md",
  "docs/deploy/operations-guide.md",
  "docs/OPS_RUNBOOK_ALO_SERVER_LAP.md",
  "docs/PRODUCTION-VERIFICATION.md",
  "docs/PRODUCTION-VERIFICATION-GUIDE.md",
  "docs/environment.md",
  "docs/HTACCESS_EXPLAINER.md",
  "docs/PROTECTED-SERVICES.md",
  "docs/DEPLOYMENT-STATE.md",
  "docs/DEPLOYMENT-ARCHITECTURE.md",
  "docs/TELEGRAM-INTEGRATION.md",
  "docs/audit/SECURITY_AND_BACKUP_STATUS.md",
  "docs/deliverables/BACKUP_RESTORE_GUIDE.md",
  "docs/deliverables/DATABASE_SETUP.md",
  "docs/deliverables/CPANEL_DEPLOYMENT_GUIDE.md",
  "docs/deliverables/CPANEL_CONFIGURATION.md",
  "docs/deliverables/CRON_SETUP.md",
  "docs/deliverables/ROLLBACK_GUIDE.md",
  "docs/deliverables/LIVE_DEPLOYMENT_REPORT.md",
  "docs/deliverables/ENVIRONMENT_VARIABLES.md",
  "docs/deliverables/SECURITY_AUDIT.md",
  "docs/deliverables/SMTP_SETUP.md",
  "docs/IMPLEMENTATION-PLAN.md",
  "docs/security-report.md",
  "docs/higher-study/acceptance-test-results.md",
  "docs/audit/PRODUCTION_DEPENDENCY_MAP.md",
  "docs/FEATURE-MATRIX.md",
  "docs/audit/DATABASE_AND_MIGRATION_REVIEW.md",
  "docs/audit/EXISTING_FEATURE_MATRIX.md",
  "docs/audit/SYSTEM_INVENTORY.md",
  "docs/PRODUCTION-HARDENING-REPAIR-REPORT.md",
];

const oldTargetPatterns = [
  "https://alaminn.info",
  "https://www.alaminn.info",
  "/home/aloeduca/alaminn.info",
  "100.94.234.101",
  "/home/alamin/alolabs-projects",
];

describe("operational documentation safety boundary", () => {
  it.each(retiredOperationalGuides)("keeps %s non-runnable", (path) => {
    const contents = readFileSync(path, "utf8");
    expect(contents).toMatch(/not (?:an )?(?:approved|verified)|historical|withdrawn|not implemented/i);
    expect(contents).not.toMatch(/^```/m);
    for (const target of oldTargetPatterns) expect(contents).not.toContain(target);
  });

  it("does not retain legacy live-database restore or mutation recipes", () => {
    const paths = [
      "docs/backup-restore.md",
      "docs/disaster-recovery.md",
      "docs/ROLLBACK-GUIDE.md",
      "docs/deliverables/BACKUP_RESTORE_GUIDE.md",
      "docs/deliverables/ROLLBACK_GUIDE.md",
    ];
    for (const path of paths) {
      const contents = readFileSync(path, "utf8");
      expect(contents).not.toMatch(/^\s*(?:bun|npm|npx)\s+run\s+[^\n]*db:restore[^\n]*--yes/m);
      expect(contents).not.toMatch(/^\s*echo\s+yes\s*\|/m);
      expect(contents).not.toMatch(/^\s*DROP\s+TABLE\b/im);
    }
  });

  it("does not publish example signing keys or default bootstrap passwords", () => {
    const contents = [
      "docs/deliverables/ENVIRONMENT_VARIABLES.md",
      "docs/deliverables/CRON_SETUP.md",
      "docs/deliverables/SMTP_SETUP.md",
    ].map((path) => readFileSync(path, "utf8")).join("\n");
    expect(contents).not.toMatch(/(?<![A-Za-z0-9])[a-f0-9]{64}(?![A-Za-z0-9])/i);
    expect(contents).not.toMatch(/ChangeMeBeforeGoingLive|password123|admin123/i);
  });
});
