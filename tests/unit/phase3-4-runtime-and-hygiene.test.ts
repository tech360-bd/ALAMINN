import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyInternalCredential } from "../../mini-services/_shared/bun-shim";

const ROOT = resolve(__dirname, "../..");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Phase 3 & 4 — Runtime, mini-service, CI/CD, and repo hygiene", () => {
  it("verifyInternalCredential accepts raw secrets containing $ (from .env.config) while rejecting modular hash prefixes", () => {
    const rawWithDollar = "prod$secret$value-with-32-plus-bytes!";
    expect(verifyInternalCredential(rawWithDollar, rawWithDollar)).toBe(true);
    expect(verifyInternalCredential("wrong-secret-value-with-32-bytes!!", rawWithDollar)).toBe(false);

    expect(verifyInternalCredential("anything-long-enough", "$2b$10$abcdefghijklmnopqrstuv")).toBe(false);
    expect(verifyInternalCredential("anything-long-enough", "sha256$deadbeef$" + "aa".repeat(32))).toBe(false);
    expect(verifyInternalCredential("anything-long-enough", "argon2id$v=19$m=65536$t=3$p=4")).toBe(false);
  });

  it("every scripts/prisma/tests file referenced in package.json scripts exists and pm2/docker contracts match", () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    for (const [name, cmd] of Object.entries(pkg.scripts)) {
      for (const [, target] of cmd.matchAll(/\b((?:scripts|prisma|tests)\/[^\s&;|"']+)/g)) {
        expect(existsSync(resolve(ROOT, target)), `package.json script "${name}" references missing file ${target}`).toBe(true);
      }
    }
    expect(pkg.scripts["pm2:start"]).toContain("alaminn-info");
    expect(pkg.scripts["pm2:reload"]).toContain("alaminn-info");
    expect(pkg.scripts["docker:run"]).toContain("127.0.0.1:3000:3000");
    expect(pkg.scripts["docker:run"]).toContain(".env.config");
    expect(pkg.devDependencies["puppeteer-core"]).toBeUndefined();
    expect(pkg.devDependencies["@sparticuz/chromium"]).toBeUndefined();
    expect(pkg.devDependencies["bun-types"]).toBeUndefined();
  });

  it("removes stray unsupported Prisma migration/RLS artifacts and hardcoded dev origin IP", () => {
    expect(existsSync(resolve(ROOT, "prisma/migrations/00000000000000_mysql_initial"))).toBe(false);
    expect(existsSync(resolve(ROOT, "prisma/rls/postgres-rls.sql"))).toBe(false);

    const nextCfg = readFileSync(resolve(ROOT, "next.config.ts"), "utf8");
    expect(nextCfg).not.toContain("21.0.4.174");
    expect(nextCfg).not.toContain("space-z.ai");
  });

  it("enforces least-privilege permissions and MySQL container build check in CI workflows", () => {
    const ci = readFileSync(resolve(ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(ci).toMatch(/^permissions:\s*\n\s*contents:\s*read/m);
    expect(ci).toContain("DATABASE_PROVIDER=mysql");
    expect(ci).toContain("node server.js");

    const sc = readFileSync(resolve(ROOT, ".github/workflows/supply-chain.yml"), "utf8");
    expect(sc).toContain("fail-on-severity: high");
  });

  it("calls loadEnvConfig() explicitly in server-ai-service.ts and all 6 mini-services", () => {
    const entrypoints = [
      "server-ai-service.ts",
      "mini-services/ai-worker/index.ts",
      "mini-services/email-worker/index.ts",
      "mini-services/audit-worker/index.ts",
      "mini-services/health-monitor/index.ts",
      "mini-services/notification-service/index.ts",
      "mini-services/messaging-channel/index.ts",
    ];
    for (const rel of entrypoints) {
      const src = readFileSync(resolve(ROOT, rel), "utf8");
      expect(src, `${rel} must invoke loadEnvConfig()`).toContain("loadEnvConfig()");
    }
  });
});
