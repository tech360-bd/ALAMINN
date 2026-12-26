import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../../..");

describe("Task 01, 08, 10, 14, 15, 16 — Provisioning, CI, Portability & Repo Hygiene", () => {
  it("remote-setup.sh contains no hardcoded passwords, does not cat .env, and uses migrations instead of db push or sed schema edits", () => {
    const script = readFileSync(join(ROOT, "remote-setup.sh"), "utf8");
    const executableLines = script
      .split("\n")
      .filter((line) => !line.trim().startsWith("#"))
      .join("\n");

    expect(script).not.toContain("MyStrongPass123");
    expect(script).not.toContain("AlAminn#2026!Owner");
    expect(executableLines).not.toMatch(/\bcat\s+\.env\b/);
    expect(executableLines).not.toContain("prisma db push");
    expect(executableLines).not.toMatch(/sed\s+-i.*prisma\/schema\.prisma/);
    expect(executableLines).toContain("umask 077");
    expect(executableLines).toContain("chmod 600 .env");
    expect(executableLines).toContain("prisma.config.mysql.ts");
    expect(executableLines).toContain("scripts/apply-sqlite-migrations.mjs");
  });

  it("remote-setup.sh fails closed when DATABASE_URL or ADMIN_BOOTSTRAP_PASSWORD is missing", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "alaminn-remote-setup-test-"));
    try {
      let exitCode = 0;
      let output = "";
      try {
        execFileSync("bash", [join(ROOT, "remote-setup.sh")], {
          cwd: tempDir,
          env: {
            NODE_ENV: "test",
            PATH: process.env.PATH || "/usr/bin:/bin",
            HOME: tempDir,
          },
          encoding: "utf8",
          stdio: "pipe",
        });
      } catch (err: unknown) {
        const e = err as { status?: number; stdout?: string; stderr?: string };
        exitCode = e.status ?? 1;
        output = `${e.stdout || ""}\n${e.stderr || ""}`;
      }
      expect(exitCode).not.toBe(0);
      expect(output).toMatch(/DATABASE_URL must be provided/i);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("start-prod.sh defaults HOSTNAME to 127.0.0.1, uses [start-prod] prefix, and enforces chmod 600", () => {
    const script = readFileSync(join(ROOT, "start-prod.sh"), "utf8");
    expect(script).toContain('export HOSTNAME="${HOSTNAME:-127.0.0.1}"');
    expect(script).not.toContain("[start-pord]");
    expect(script).toContain("[start-prod]");
    expect(script).toContain("umask 077");
    expect(script).toContain("chmod 600");
  });

  it("GitHub workflows use Node 24-compatible action versions and CI blocks on Prisma migration drift", () => {
    const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    const supplyChain = readFileSync(join(ROOT, ".github/workflows/supply-chain.yml"), "utf8");
    // Node 24-compatible major versions (v7/v8/v3 as applicable), pinned to immutable SHAs.
    expect(ci).toMatch(/actions\/checkout@[0-9a-f]{40}\s+#\s*v7/);
    expect(ci).toMatch(/actions\/setup-node@[0-9a-f]{40}\s+#\s*v7/);
    expect(ci).toMatch(/actions\/setup-python@[0-9a-f]{40}\s+#\s*v7/);
    expect(ci).toMatch(/actions\/upload-artifact@[0-9a-f]{40}\s+#\s*v7/);
    // Gitleaks runs as a pinned direct binary download (supply-chain.yml):
    // the gitleaks-action is not used because the read-only workflow token
    // cannot post its annotations/PR comments, which made findings opaque.
    expect(supplyChain).not.toContain("gitleaks/gitleaks-action@");
    expect(supplyChain).toContain("gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz");
    // All non-local workflow action refs must be SHA-pinned.
    for (const [name, content] of [["ci", ci], ["supply-chain", supplyChain]] as const) {
      const uses = [...content.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)].map((m) => m[1]);
      for (const ref of uses) {
        if (ref.startsWith("./")) continue;
        expect(ref, `${name} workflow uses unpinned ref: ${ref}`).toMatch(/@[0-9a-f]{40}$/);
      }
    }
    // Drift gates are structural (scripts/check-schema-drift.mjs): they block
    // the PR on any table/column/type/nullability/index/FK divergence between
    // the checked-in migrations and schemas. `prisma migrate diff --exit-code`
    // was replaced 2026-12-26 because it also flags default-only differences,
    // which this codebase intentionally does not track in the database.
    expect(ci).toContain("node scripts/check-schema-drift.mjs sqlite");
    expect(ci).toContain("node scripts/check-schema-drift.mjs mysql");
    expect(ci).not.toContain("prisma migrate diff");
    expect(ci).not.toContain("::warning::SQLite Prisma catalog drift detected");
    expect(ci).not.toContain("::warning::MariaDB Prisma catalog drift detected");
  });

  it("CI is PR-only and read-only: no deployment, no protected-branch push, no auto-merge", () => {
    const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    const supplyChain = readFileSync(join(ROOT, ".github/workflows/supply-chain.yml"), "utf8");
    for (const [name, content] of [["ci", ci], ["supply-chain", supplyChain]] as const) {
      // Trigger surface: pull requests and manual runs only — no push or
      // schedule-triggered execution that could act outside the review flow.
      expect(content, `${name} must trigger on pull_request`).toContain("pull_request");
      expect(content, `${name} must not trigger on push events`).not.toMatch(/^on:\s*(?:\n\s+.*)?\n\s+push:/m);
      // Least privilege: the workflow token stays read-only.
      expect(content).toMatch(/^permissions:\s*\n\s*contents:\s*read/m);
      // No deployment path from CI: no remote shell/copy, no deploy scripts,
      // no PM2/systemd process control, no merge automation.
      expect(content, `${name} must not run remote shell commands`).not.toMatch(/\b(ssh|scp|rsync)\b/);
      expect(content, `${name} must not invoke deployment scripts`).not.toMatch(/deploy\/(deploy|deploy-release|rollback|install)\.sh/);
      expect(content, `${name} must not control processes with pm2`).not.toContain("pm2 ");
      expect(content, `${name} must not auto-merge pull requests`).not.toMatch(/gh pr merge|auto-merge/i);
      // No repository secrets may be wired into workflow steps (per-run
      // generated values only; GITHUB_TOKEN is provided by the runner).
      const secretRefs = [...content.matchAll(/secrets\.([A-Z_0-9]+)/g)].map((m) => m[1]);
      for (const ref of secretRefs) {
        expect(ref, `${name} references non-runner secret ${ref}`).toBe("GITHUB_TOKEN");
      }
    }
  });

  it("the E2E job runs the standalone build and fails when zero tests executed", () => {
    const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    const runner = readFileSync(join(ROOT, "tests/fixtures/run-e2e.mjs"), "utf8");
    // The E2E job must exercise the production standalone bundle, not a dev server.
    expect(ci).toContain("tests/fixtures/run-e2e.mjs");
    expect(runner).toContain("server.js");
    // Zero-executed runs must not present as successful coverage.
    expect(runner).toContain("summary.executed === 0");
    expect(runner).toContain("NOT successful coverage");
    // Per-run disposable credentials only — nothing is read from repository secrets.
    expect(runner).not.toMatch(/secrets\.[A-Z_0-9]+/);
  });

  it("eliminates hardcoded /home/z/my-project developer paths from runtime, seed, and audit scripts", () => {
    const targets = [
      "src/app/api/uci/audit/route.ts",
      "prisma/seed-verified-universities.ts",
      "scripts/audit_existing_data.py",
      "scripts/extract_alo_dataset.py",
    ];
    for (const rel of targets) {
      const content = readFileSync(join(ROOT, rel), "utf8");
      expect(content, `${rel} must not contain /home/z/my-project`).not.toContain(
        "/home/z/my-project",
      );
    }
  });

  it("enforces single npm lockfile and removes unused submodule gitlinks and root clutter", () => {
    expect(existsSync(join(ROOT, "package-lock.json"))).toBe(true);
    expect(existsSync(join(ROOT, "bun.lock"))).toBe(false);
    expect(existsSync(join(ROOT, ".gitmodules"))).toBe(false);
    expect(existsSync(join(ROOT, "check-db.mjs"))).toBe(false);
    expect(existsSync(join(ROOT, "SHA256SUMS.txt"))).toBe(false);
    expect(existsSync(join(ROOT, "audit-site.js"))).toBe(false);
    expect(existsSync(join(ROOT, "scripts/audit-site.js"))).toBe(true);
  });
});
