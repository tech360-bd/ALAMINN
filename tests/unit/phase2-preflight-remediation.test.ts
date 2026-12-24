import { describe, it, expect, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { _resetEnv, env } from "@/lib/env";
import {
  DEV_FALLBACK_SECRET,
  isPlaceholderOrDevSecret,
  resolveAuthSecret,
  resolveStaffSecret,
} from "@/lib/auth/secret";
import { clientIp, normalizeProxyIpHeaders, rateLimitKey } from "@/lib/auth/ratelimit";

const ROOT = resolve(__dirname, "..", "..");
const CHECK_ENV = join(ROOT, "scripts", "check-env.mjs");
const RELEASE_BACKUP = join(ROOT, "scripts", "release-backup.mjs");
const SERVER_JS = join(ROOT, "server.js");
const PRISMA_RELEASE_CONFIG = join(ROOT, "prisma.release.config.mjs");
const ECOSYSTEM_CONFIG = join(ROOT, "ecosystem.config.cjs");

const tempDirs: string[] = [];
function makeTempDir(prefix = "alaminn-p2-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function randHex(bytes = 32): string {
  return randomBytes(bytes).toString("hex");
}

function validProdEnv(overrides: Record<string, string | undefined> = {}): Record<string, string> {
  const base: Record<string, string | undefined> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    NODE_ENV: "production",
    DATABASE_PROVIDER: "sqlite",
    DATABASE_URL: "file:/tmp/alaminn-p2-fixture.db",
    JWT_SECRET: randHex(32),
    SESSION_SECRET: randHex(32),
    CRON_SECRET: randHex(32),
    INTEGRATION_ENCRYPTION_KEY: randHex(32),
    MFA_ENCRYPTION_KEY: randHex(32),
    INTERNAL_SERVICE_SECRET: randHex(32),
    NEXT_PUBLIC_SITE_URL: "https://alaminn.info",
    EMAIL_FROM: "Al Aminn <noreply@alaminn.info>",
    ...overrides,
  };
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) {
    if (v !== undefined) clean[k] = v;
  }
  return clean;
}

function runCheckEnv(envVars: Record<string, string>, cwd?: string) {
  return spawnSync(process.execPath, [CHECK_ENV], {
    cwd: cwd ?? makeTempDir("alaminn-envcheck-"),
    env: envVars as NodeJS.ProcessEnv,
    encoding: "utf8",
  });
}

function runPrismaReleaseConfig(envVars: Record<string, string>, cwd: string) {
  const url = pathToFileURL(PRISMA_RELEASE_CONFIG).href;
  return spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `import cfg from ${JSON.stringify(url)}; console.log(JSON.stringify(cfg));`],
    {
      cwd,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ...envVars } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    },
  );
}

const originalEnv = { ...process.env };
afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
  _resetEnv();
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P2-01: EMAIL_FROM canonicalization and deprecated SMTP_FROM fallback", () => {
  it("fails check-env when both EMAIL_FROM and SMTP_FROM are missing or whitespace-only in prod", () => {
    const missing = runCheckEnv(validProdEnv({ EMAIL_FROM: undefined }));
    expect(missing.status).toBe(1);
    expect(missing.stdout).toMatch(/EMAIL_FROM.*MISSING/i);

    const blank = runCheckEnv(validProdEnv({ EMAIL_FROM: "   ", SMTP_FROM: "\t" }));
    expect(blank.status).toBe(1);
    expect(blank.stdout).toMatch(/EMAIL_FROM.*MISSING/i);
  });

  it("passes check-env with EMAIL_FROM and rejects placeholder EMAIL_FROM", () => {
    const ok = runCheckEnv(validProdEnv());
    expect(ok.status).toBe(0);

    const placeholder = runCheckEnv(validProdEnv({ EMAIL_FROM: "__CHANGE_ME__" }));
    expect(placeholder.status).toBe(1);
    expect(placeholder.stdout).toMatch(/EMAIL_FROM.*PLACEHOLDER/i);
  });

  it("accepts SMTP_FROM as a deprecated fallback with a warning in check-env and src/lib/env.ts", () => {
    const res = runCheckEnv(
      validProdEnv({ EMAIL_FROM: undefined, SMTP_FROM: "Al Aminn <legacy@alaminn.info>" }),
    );
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/EMAIL_FROM \(via SMTP_FROM\).*DEPRECATED/i);

    Object.assign(process.env, {
      NODE_ENV: "production",
      DATABASE_URL: "file:/tmp/alaminn-p2-env.db",
      JWT_SECRET: randHex(32),
      SMTP_FROM: "Al Aminn <legacy@alaminn.info>",
    });
    delete process.env.EMAIL_FROM;
    _resetEnv();
    expect(env().emailFrom).toBe("Al Aminn <legacy@alaminn.info>");

    process.env.EMAIL_FROM = "Al Aminn <canonical@alaminn.info>";
    _resetEnv();
    expect(env().emailFrom).toBe("Al Aminn <canonical@alaminn.info>");

    process.env.EMAIL_FROM = "   ";
    delete process.env.SMTP_FROM;
    _resetEnv();
    expect(() => env()).toThrow(/EMAIL_FROM is missing/);
  });

  it("rejects missing EMAIL_FROM in server.js fail-fast startup validation", () => {
    const res = spawnSync(process.execPath, [SERVER_JS], {
      env: validProdEnv({ EMAIL_FROM: undefined }) as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 5000,
    });
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/EMAIL_FROM is required in production/i);
  });

  it("references EMAIL_FROM rather than SMTP_FROM in service-reviews and supports fallback in email providers", () => {
    const sr = readFileSync(join(ROOT, "src/lib/service-reviews/service.ts"), "utf8");
    expect(sr).not.toContain("SMTP_FROM");
    const providers = readFileSync(join(ROOT, "src/lib/email/providers.ts"), "utf8");
    expect(providers).toContain("process.env.EMAIL_FROM");
    expect(providers).toContain("process.env.SMTP_FROM");
  });
});

describe("P2-02: Secret placeholder rejection, entropy, and cross-category reuse", () => {
  const placeholders = [
    "__GENERATE_openssl_rand_hex_32__", // exact 32-byte placeholder from .env.production.example
    "<REPLACE_WITH_openssl_rand_hex_32>", // 34-byte placeholder from .env.config.example
    "replace-with-openssl-rand-hex-32", // 32-byte placeholder from .env.config.example
    "CHANGE_ME_123456789012345678901234567890",
    "your-super-secret-jwt-key-goes-here-1234",
    DEV_FALLBACK_SECRET,
  ];

  it.each(placeholders)("rejects placeholder secret (%s) in check-env, server.js, and secret.ts without printing it", (value) => {
    expect(isPlaceholderOrDevSecret(value)).toBe(true);

    const check = runCheckEnv(validProdEnv({ JWT_SECRET: value }));
    expect(check.status).toBe(1);
    expect(check.stdout).toMatch(/PLACEHOLDER/i);
    expect(check.stdout + check.stderr).not.toContain(value);

    const srv = spawnSync(process.execPath, [SERVER_JS], {
      env: validProdEnv({ SESSION_SECRET: value }) as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 5000,
    });
    expect(srv.status).toBe(1);
    expect(srv.stderr).toMatch(/SESSION_SECRET.*PLACEHOLDER/i);
    expect(srv.stdout + srv.stderr).not.toContain(value);

    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.JWT_SECRET = value;
    process.env.SESSION_SECRET = value;
    expect(() => resolveAuthSecret()).toThrow(/placeholder/i);
    expect(resolveStaffSecret()).toBeNull();
  });

  it("rejects placeholder JWT_SECRET inside src/lib/env.ts in production", () => {
    Object.assign(process.env, {
      NODE_ENV: "production",
      DATABASE_URL: "file:/tmp/alaminn-p2.db",
      JWT_SECRET: "__GENERATE_openssl_rand_hex_32__",
      EMAIL_FROM: "noreply@alaminn.info",
    });
    _resetEnv();
    expect(() => env()).toThrow(/placeholder/i);
  });

  it("rejects short (< 32 bytes) and low-entropy repeated secrets without echoing them", () => {
    const shortVal = "too-short-canary-987654";
    const rShort = runCheckEnv(validProdEnv({ CRON_SECRET: shortVal }));
    expect(rShort.status).toBe(1);
    expect(rShort.stdout).toMatch(/TOO SHORT/i);
    expect(rShort.stdout + rShort.stderr).not.toContain(shortVal);

    for (const weak of ["a".repeat(64), "ab".repeat(32), "1234".repeat(16)]) {
      const rWeak = runCheckEnv(validProdEnv({ MFA_ENCRYPTION_KEY: weak }));
      expect(rWeak.status).toBe(1);
      expect(rWeak.stdout).toMatch(/WEAK\/REPEATED/i);
      expect(rWeak.stdout + rWeak.stderr).not.toContain(weak);
    }
  });

  it("detects cross-category reuse while treating JWT_SECRET and AUTH_SECRET as one alias category", () => {
    const shared = randHex(32);
    const reused = runCheckEnv(validProdEnv({ JWT_SECRET: shared, SESSION_SECRET: shared }));
    expect(reused.status).toBe(1);
    expect(reused.stdout).toMatch(/SECRET_REUSE.*JWT_SECRET.*SESSION_SECRET/);
    expect(reused.stdout + reused.stderr).not.toContain(shared);

    const alias = runCheckEnv(validProdEnv({ JWT_SECRET: shared, AUTH_SECRET: shared }));
    expect(alias.status).toBe(0);
    expect(alias.stdout + alias.stderr).not.toContain(shared);
  });

  it("rejects DATABASE_URL placeholders and MySQL URL query options without leaking credentials", () => {
    const ph = runCheckEnv(
      validProdEnv({
        DATABASE_PROVIDER: "mysql",
        DATABASE_URL: "mysql://__DB_USER__:__DB_PASSWORD__@127.0.0.1:3306/__DB_NAME__",
      }),
    );
    expect(ph.status).toBe(1);
    expect(ph.stdout).toMatch(/DATABASE_URL contains an unreplaced template placeholder/i);
    expect(ph.stdout + ph.stderr).not.toContain("__DB_PASSWORD__");

    const secretPw = "SuperSecretDbPass!9922";
    const qs = runCheckEnv(
      validProdEnv({
        DATABASE_PROVIDER: "mysql",
        DATABASE_URL: `mysql://app:${secretPw}@127.0.0.1:3306/alaminn?ssl=true`,
      }),
    );
    expect(qs.status).toBe(1);
    expect(qs.stdout).toMatch(/must not include URL query\/hash options/i);
    expect(qs.stdout + qs.stderr).not.toContain(secretPw);
  });
});

describe("P2-03: prisma.release.config.mjs layered env loading and MySQL enforcement", () => {
  it("1. loads complete .env.config.local", () => {
    const dir = makeTempDir();
    writeFileSync(
      join(dir, ".env.config.local"),
      "DATABASE_PROVIDER=mysql\nDATABASE_URL=mysql://u:p@127.0.0.1:3306/local_db\n",
    );
    const res = runPrismaReleaseConfig({ NODE_ENV: "production" }, dir);
    expect(res.status).toBe(0);
    const cfg = JSON.parse(res.stdout);
    expect(cfg.datasource.url).toBe("mysql://u:p@127.0.0.1:3306/local_db");
    expect(cfg.schema).toBe("./prisma/schema.mysql.prisma");
  });

  it("2. merges partial .env.config.local with .env.config without overwriting local keys", () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, ".env.config.local"), "DATABASE_PROVIDER=mysql\n");
    writeFileSync(
      join(dir, ".env.config"),
      "DATABASE_PROVIDER=sqlite\nDATABASE_URL=mysql://u:p@127.0.0.1:3306/base_db\n",
    );
    const res = runPrismaReleaseConfig({ NODE_ENV: "production" }, dir);
    expect(res.status).toBe(0);
    const cfg = JSON.parse(res.stdout);
    expect(cfg.datasource.url).toBe("mysql://u:p@127.0.0.1:3306/base_db");
    expect(cfg.schema).toBe("./prisma/schema.mysql.prisma");
    expect(cfg.migrations.path).toBe("./prisma/migrations/mysql");
  });

  it("3. falls back to .env.config when .env.config.local is absent", () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, ".env.config"), "DATABASE_URL=file:/tmp/only-config.db\n");
    const res = runPrismaReleaseConfig({ NODE_ENV: "production" }, dir);
    expect(res.status).toBe(0);
    expect(JSON.parse(res.stdout).datasource.url).toBe("file:/tmp/only-config.db");
  });

  it("4. falls back to legacy .env when no canonical file exists (and ignores .env when canonical exists)", () => {
    const legacyDir = makeTempDir();
    writeFileSync(join(legacyDir, ".env"), "DATABASE_URL=file:/tmp/legacy-env.db\n");
    const legacyRes = runPrismaReleaseConfig({ NODE_ENV: "production" }, legacyDir);
    expect(legacyRes.status).toBe(0);
    expect(JSON.parse(legacyRes.stdout).datasource.url).toBe("file:/tmp/legacy-env.db");

    const isolatedDir = makeTempDir();
    writeFileSync(join(isolatedDir, ".env.config"), "DATABASE_PROVIDER=mysql\n");
    writeFileSync(join(isolatedDir, ".env"), "DATABASE_URL=mysql://u:p@127.0.0.1:3306/leaked\n");
    const isolatedRes = runPrismaReleaseConfig({ NODE_ENV: "production" }, isolatedDir);
    expect(isolatedRes.status).not.toBe(0);
    expect(isolatedRes.stderr).toMatch(/explicit absolute SQLite|DATABASE_URL/i);
  });

  it("5. preserves existing process.env precedence while filling missing vars from .env.config", () => {
    const dir = makeTempDir();
    writeFileSync(
      join(dir, ".env.config"),
      "DATABASE_PROVIDER=mysql\nDATABASE_URL=mysql://u:p@127.0.0.1:3306/file_db\n",
    );
    const res = runPrismaReleaseConfig(
      { NODE_ENV: "production", DATABASE_URL: "mysql://u:p@127.0.0.1:3306/env_db" },
      dir,
    );
    expect(res.status).toBe(0);
    expect(JSON.parse(res.stdout).datasource.url).toBe("mysql://u:p@127.0.0.1:3306/env_db");

    // Provider conflict from .env.config is caught even when DATABASE_URL is in process.env
    const conflict = runPrismaReleaseConfig(
      { NODE_ENV: "production", DATABASE_URL: "file:/tmp/from-env.db" },
      dir,
    );
    expect(conflict.status).not.toBe(0);
    expect(conflict.stderr).toMatch(/does not match DATABASE_PROVIDER=mysql/i);
  });

  it("6. fails closed on missing DATABASE_URL (no SQLite fallback)", () => {
    const dir = makeTempDir();
    const res = runPrismaReleaseConfig({ NODE_ENV: "production" }, dir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/Release requires an explicit/i);
  });

  it("7. enforces production MySQL contract (mismatch, query options, placeholders)", () => {
    const dir = makeTempDir();
    const mismatch = runPrismaReleaseConfig(
      { NODE_ENV: "production", DATABASE_PROVIDER: "mysql", DATABASE_URL: "file:/tmp/x.db" },
      dir,
    );
    expect(mismatch.status).not.toBe(0);

    // Explicit TLS options are normalized to `sslaccept=strict` for Prisma;
    // unknown/unsupported options still fail closed.
    const qs = runPrismaReleaseConfig(
      {
        NODE_ENV: "production",
        DATABASE_PROVIDER: "mysql",
        DATABASE_URL: "mysql://u:p@127.0.0.1:3306/db?ssl=true",
      },
      dir,
    );
    expect(qs.status).toBe(0);
    expect(qs.stdout).toContain("sslaccept=strict");
    const badOpt = runPrismaReleaseConfig(
      {
        NODE_ENV: "production",
        DATABASE_PROVIDER: "mysql",
        DATABASE_URL: "mysql://u:p@127.0.0.1:3306/db?allowPublicKeyRetrieval=true",
      },
      dir,
    );
    expect(badOpt.status).not.toBe(0);

    const ph = runPrismaReleaseConfig(
      {
        NODE_ENV: "production",
        DATABASE_PROVIDER: "mysql",
        DATABASE_URL: "mysql://__DB_USER__:__DB_PASSWORD__@127.0.0.1:3306/__DB_NAME__",
      },
      dir,
    );
    expect(ph.status).not.toBe(0);
  });
});

describe("P2-04: Network binding and reverse-proxy defaults", () => {
  it("ecosystem.config.cjs defaults to 127.0.0.1:3056, app alaminn-info, server.js, without TRUST_PROXY=true", () => {
    const dir = makeTempDir();
    const res = spawnSync(
      process.execPath,
      ["-e", `console.log(JSON.stringify(require(${JSON.stringify(ECOSYSTEM_CONFIG)}).apps[0]))`],
      { env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ALAMINN_APP_CWD: dir } as unknown as NodeJS.ProcessEnv, encoding: "utf8" },
    );
    expect(res.status).toBe(0);
    const app = JSON.parse(res.stdout);
    expect(app.name).toBe("alaminn-info");
    expect(app.script).toBe("server.js");
    expect(app.env.HOSTNAME).toBe("127.0.0.1");
    expect(app.env.PORT).toBe(3056);
    expect(app.env.TRUST_PROXY).toBeUndefined();

    // Respects explicit override when needed (e.g., behind dedicated firewall)
    const override = spawnSync(
      process.execPath,
      ["-e", `console.log(JSON.stringify(require(${JSON.stringify(ECOSYSTEM_CONFIG)}).apps[0].env))`],
      {
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ALAMINN_APP_CWD: dir, HOSTNAME: "0.0.0.0", PORT: "3099" } as unknown as NodeJS.ProcessEnv,
        encoding: "utf8",
      },
    );
    expect(override.status).toBe(0);
    const envOut = JSON.parse(override.stdout);
    expect(envOut.HOSTNAME).toBe("0.0.0.0");
    expect(envOut.PORT).toBe(3099);
  });

  it("server.js, .env.production.example, Nginx, and OLS enforce loopback + TRUST_PROXY=false defaults", () => {
    const serverSrc = readFileSync(SERVER_JS, "utf8");
    expect(serverSrc).toContain('process.env.HOSTNAME = (process.env.HOSTNAME || "127.0.0.1").trim()');
    expect(serverSrc).toContain('process.env.PORT = (process.env.PORT || "3056").trim()');

    const prodExample = readFileSync(join(ROOT, ".env.production.example"), "utf8");
    expect(prodExample).toContain('TRUST_PROXY="false"');

    const nginx = readFileSync(join(ROOT, "deploy/nginx-alaminn-info.conf"), "utf8");
    expect(nginx).toContain("127.0.0.1:3056");
    expect(nginx).toContain("127.0.0.1:3010");
    expect(nginx).toContain("location = /socket.io/umc");

    const ols = readFileSync(join(ROOT, "deploy/ols-vhost.conf"), "utf8");
    expect(ols).toContain("127.0.0.1:3056");
    expect(ols).toContain("127.0.0.1:3010");
    expect(ols).toMatch(/context \/socket\.io\/umc[\s\S]*header\s+X-Real-IP\s+\$REMOTE_ADDR/);
  });
});

describe("P2-05: Backup verification template and script consistency", () => {
  it(".env.production.example accurately documents BACKUP_VERIFY_DATABASE_URL (no DATABASE_URL default)", () => {
    const tpl = readFileSync(join(ROOT, ".env.production.example"), "utf8");
    expect(tpl).not.toMatch(/defaults to DATABASE_URL/i);
    expect(tpl).toContain("alaminn_backup_verify_");
    expect(tpl).toContain("BACKUP_VERIFY_DATABASE_URL");
  });

  it("rejects invalid release-backup.mjs configurations without leaking passwords", () => {
    const dir = makeTempDir();
    const outPrefix = join(dir, "backup-1");
    const run = (args: string[], extraEnv: Record<string, string | undefined>) => {
      const clean: Record<string, string> = { PATH: process.env.PATH ?? "/usr/bin:/bin" };
      for (const [k, v] of Object.entries(extraEnv)) {
        if (v !== undefined) clean[k] = v;
      }
      return spawnSync(process.execPath, [RELEASE_BACKUP, ...args], { env: clean as NodeJS.ProcessEnv, encoding: "utf8" });
    };

    // Missing DATABASE_URL
    const noDb = run([outPrefix, "--approved"], {});
    expect(noDb.status).toBe(1);
    expect(noDb.stderr).toMatch(/DATABASE_URL is not set/i);

    // Missing --approved
    const noApprove = run([outPrefix], { NODE_ENV: "production", DATABASE_URL: "file:/tmp/x.db" });
    expect(noApprove.status).toBe(1);
    expect(noApprove.stderr).toMatch(/--approved/);

    // Missing destination directory
    const noDir = run([join(dir, "missing-subdir", "b1"), "--approved"], {
      DATABASE_URL: "mysql://live_u:LivePass!123@127.0.0.1:3306/alaminn",
    });
    expect(noDir.status).toBe(1);
    expect(noDir.stderr).toMatch(/mkdir -p/);
    expect(noDir.stderr).not.toContain("LivePass!123");

    // Missing BACKUP_VERIFY_DATABASE_URL
    const noVerify = run([outPrefix, "--approved"], {
      DATABASE_URL: "mysql://live_u:LivePass!123@127.0.0.1:3306/alaminn",
    });
    expect(noVerify.status).toBe(1);
    expect(noVerify.stderr).toMatch(/BACKUP_VERIFY_DATABASE_URL is required/i);
    expect(noVerify.stderr).not.toContain("LivePass!123");

    // Same DB as production
    const sameDb = run([outPrefix, "--approved"], {
      DATABASE_URL: "mysql://live_u:LivePass!123@127.0.0.1:3306/alaminn",
      BACKUP_VERIFY_DATABASE_URL: "mysql://verify_u:VerPass!456@127.0.0.1:3306/alaminn",
    });
    expect(sameDb.status).toBe(1);
    expect(sameDb.stderr).toMatch(/must not target the production DATABASE_URL database/i);
    expect(sameDb.stderr).not.toContain("VerPass!456");

    // Wrong database prefix
    const badPrefix = run([outPrefix, "--approved"], {
      DATABASE_URL: "mysql://live_u:LivePass!123@127.0.0.1:3306/alaminn",
      BACKUP_VERIFY_DATABASE_URL: "mysql://verify_u:VerPass!456@127.0.0.1:3306/scratch_db",
    });
    expect(badPrefix.status).toBe(1);
    expect(badPrefix.stderr).toMatch(/must start with alaminn_backup_verify_/i);

    // Same DB user as production
    const sameUser = run([outPrefix, "--approved"], {
      DATABASE_URL: "mysql://live_u:LivePass!123@127.0.0.1:3306/alaminn",
      BACKUP_VERIFY_DATABASE_URL: "mysql://live_u:LivePass!123@127.0.0.1:3306/alaminn_backup_verify_01",
    });
    expect(sameUser.status).toBe(1);
    expect(sameUser.stderr).toMatch(/distinct restricted database user/i);

    // Missing mariadb client binaries
    const emptyBin = join(dir, "empty-bin");
    mkdirSync(emptyBin);
    const noBin = run([outPrefix, "--approved"], {
      PATH: emptyBin,
      DATABASE_URL: "mysql://live_u:LivePass!123@127.0.0.1:3306/alaminn",
      BACKUP_VERIFY_DATABASE_URL: "mysql://verify_u:VerPass!456@127.0.0.1:3306/alaminn_backup_verify_01",
    });
    expect(noBin.status).toBe(1);
    expect(noBin.stderr).toMatch(/Required binary "mariadb" is not executable on PATH/i);
  });

  it("restore-db.ts explicitly states SQLite-only scope", () => {
    const src = readFileSync(join(ROOT, "scripts/restore-db.ts"), "utf8");
    expect(src).toMatch(/SQLite-ONLY/i);
    expect(src).toMatch(/MySQL\/MariaDB/i);
  });
});

describe("P2-06: Auxiliary script consistency", () => {
  it("aligns deploy/alaminn-info.service, scripts/verify-production.sh, deploy/ecosystem.pm2.cjs, and port 3056", () => {
    const unit = readFileSync(join(ROOT, "deploy/alaminn-info.service"), "utf8");
    expect(unit).toMatch(/^ExecStart=.*\/var\/www\/alaminn-info\/server\.js$/m);
    expect(unit).not.toMatch(/^ExecStart=.*\.next\/standalone/m);
    expect(unit).toContain(".env.config");
    expect(unit).toContain("PORT=3056");
    expect(unit).toContain("HOSTNAME=127.0.0.1");

    const verify = readFileSync(join(ROOT, "scripts/verify-production.sh"), "utf8");
    expect(verify).toContain("--max-old-space-size=3072");
    expect(verify).toContain("scripts/prisma-generate.mjs");
    expect(verify).toContain("npm run test:unit");
    expect(verify).not.toMatch(/npm run test(\s|$|;)/);

    const pm2Wrapper = readFileSync(join(ROOT, "deploy/ecosystem.pm2.cjs"), "utf8");
    expect(pm2Wrapper).toContain("alaminn-info");

    for (const rel of ["deploy/deploy-release.sh", "deploy/rollback.sh", "deploy/healthcheck.sh"]) {
      const text = readFileSync(join(ROOT, rel), "utf8");
      expect(text).toContain("3056");
      expect(text).not.toContain("3076");
    }

    for (const rel of [
      "start-prod.sh",
      "deploy/deploy.sh",
      "deploy/install.sh",
      "deploy/cpanel/redeploy.sh",
      "deploy/cpanel/setup-cpanel.sh",
      "scripts/install-server.sh",
    ]) {
      expect(readFileSync(join(ROOT, rel), "utf8")).toMatch(/DEPRECATED|LEGACY/);
    }
    for (const rel of ["deploy/backup-sqlite.sh", "deploy/restore-sqlite.sh", "deploy/verify-backup.sh"]) {
      expect(readFileSync(join(ROOT, rel), "utf8")).toMatch(/SQLite-ONLY/);
    }
  });
});

describe("Step 8: Cloudflare and unverified forwarding headers are never trusted directly", () => {
  it("strips cf-connecting-ip, true-client-ip, forwarded, and spoofed x-real-ip when TRUST_PROXY is off", () => {
    delete process.env.TRUST_PROXY;
    const h = normalizeProxyIpHeaders(
      new Headers({
        "cf-connecting-ip": "203.0.113.10",
        "true-client-ip": "203.0.113.11",
        forwarded: "for=203.0.113.12",
        "x-forwarded-for": "203.0.113.13",
        "x-real-ip": "203.0.113.14",
      }),
    );
    expect(h.get("cf-connecting-ip")).toBeNull();
    expect(h.get("true-client-ip")).toBeNull();
    expect(h.get("forwarded")).toBeNull();
    expect(h.get("x-forwarded-for")).toBeNull();
    expect(h.get("x-real-ip")).toBeNull();

    const req = new Request("https://alaminn.info/api/v1/auth/login", {
      headers: { "cf-connecting-ip": "203.0.113.10", "x-real-ip": "203.0.113.14" },
    });
    expect(clientIp(req)).toBe("unknown");
    expect(rateLimitKey(req)).toMatch(/^unknown:/);
  });

  it("uses only proxy-verified x-real-ip (ignoring cf-connecting-ip) when TRUST_PROXY=true", () => {
    process.env.TRUST_PROXY = "true";
    const h = normalizeProxyIpHeaders(
      new Headers({
        "cf-connecting-ip": "198.51.100.99",
        "true-client-ip": "198.51.100.98",
        "x-real-ip": "192.0.2.50",
      }),
    );
    expect(h.get("x-real-ip")).toBe("192.0.2.50");
    expect(h.get("x-forwarded-for")).toBe("192.0.2.50");
    expect(h.get("cf-connecting-ip")).toBeNull();
    expect(h.get("true-client-ip")).toBeNull();
  });
});
