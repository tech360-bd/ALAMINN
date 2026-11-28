import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], { encoding: "utf8" }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});

vi.mock("@/lib/social/policy-server", () => ({
  getGlobalState: vi.fn(async () => ({ publishingEnabled: true })),
}));

import { db } from "@/lib/db";
import { publishDueContent } from "@/lib/social/publisher";

afterAll(async () => {
  await db.$disconnect();
  rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
});

async function makeClaim(suffix: string, targetUpdatedAt: Date) {
  const account = await db.socialAccount.create({
    data: { platform: "facebook", externalId: `page-${suffix}`, displayName: `Page ${suffix}`, status: "connected" },
  });
  const staleAt = new Date(Date.now() - 60 * 60_000);
  const content = await db.socialContent.create({
    data: {
      title: `Stale claim ${suffix}`,
      body: "Recovery fixture",
      status: "publishing",
      updatedAt: staleAt,
    },
  });
  const target = await db.socialContentTarget.create({
    data: {
      contentId: content.id,
      accountId: account.id,
      status: "publishing",
      attempts: 1,
      updatedAt: targetUpdatedAt,
    },
  });
  return { account, content, target, staleAt };
}

describe("social publishing stale-claim recovery", () => {
  it("releases abandoned provider claims to failed/manual review without retrying", async () => {
    const staleAt = new Date(Date.now() - 60 * 60_000);
    const fixture = await makeClaim(`stale-${Date.now()}`, staleAt);

    const result = await publishDueContent();
    const [content, target] = await Promise.all([
      db.socialContent.findUnique({ where: { id: fixture.content.id } }),
      db.socialContentTarget.findUnique({ where: { id: fixture.target.id } }),
    ]);

    expect(result.failed).toBe(1);
    expect(content?.status).toBe("failed");
    expect(target).toMatchObject({ status: "failed", attempts: 1 });
    expect(target?.error).toMatch(/outcome is unknown.*verify the provider/i);
    // The scheduled-content query excludes this now-failed item. It is never
    // blindly re-sent after a crash with an ambiguous provider outcome.
    expect(await db.socialContent.count({ where: { id: fixture.content.id, status: "scheduled" } })).toBe(0);

    await db.socialContent.delete({ where: { id: fixture.content.id } });
    await db.socialAccount.delete({ where: { id: fixture.account.id } });
  });

  it("does not fail a target refreshed after the stale selection", async () => {
    const fixture = await makeClaim(`race-${Date.now()}`, new Date(Date.now() - 60 * 60_000));
    const originalUpdateMany = db.socialContentTarget.updateMany.bind(db.socialContentTarget);
    const race = vi.spyOn(db.socialContentTarget, "updateMany").mockImplementation((args) => {
      const refreshThenUpdate = async () => {
        await db.socialContentTarget.update({
          where: { id: fixture.target.id },
          data: { updatedAt: new Date() },
        });
        return originalUpdateMany(args);
      };
      return refreshThenUpdate() as ReturnType<typeof db.socialContentTarget.updateMany>;
    });

    let result: Awaited<ReturnType<typeof publishDueContent>>;
    try {
      result = await publishDueContent();
    } finally {
      race.mockRestore();
    }

    const [content, target] = await Promise.all([
      db.socialContent.findUnique({ where: { id: fixture.content.id } }),
      db.socialContentTarget.findUnique({ where: { id: fixture.target.id } }),
    ]);
    expect(result.failed).toBe(0);
    expect(content?.status).toBe("publishing");
    expect(target?.status).toBe("publishing");

    await db.socialContent.delete({ where: { id: fixture.content.id } });
    await db.socialAccount.delete({ where: { id: fixture.account.id } });
  });

  it("leaves a recently progressing claim alone even when the parent claim is old", async () => {
    const fixture = await makeClaim(`active-${Date.now()}`, new Date());

    await publishDueContent();
    const [content, target] = await Promise.all([
      db.socialContent.findUnique({ where: { id: fixture.content.id } }),
      db.socialContentTarget.findUnique({ where: { id: fixture.target.id } }),
    ]);
    expect(content?.status).toBe("publishing");
    expect(target?.status).toBe("publishing");

    await db.socialContent.delete({ where: { id: fixture.content.id } });
    await db.socialAccount.delete({ where: { id: fixture.account.id } });
  });
});
