import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], { encoding: "utf8" }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});

vi.mock("@/lib/auth", () => ({
  getSessionFromRequest: vi.fn(async () => null),
  requireAuth: vi.fn(async () => ({
    user: {
      userId: "comment-body-limit-test-user",
      role: "OWNER",
      email: "comment-body-limit@example.invalid",
      name: "Body Limit Test",
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    },
    error: null,
  })),
}));

import { db } from "@/lib/db";
import { POST as createComment } from "@/app/api/v1/public/comments/route";
import { POST as reportComment } from "@/app/api/v1/public/comments/[commentId]/report/route";

afterAll(async () => {
  await db.$disconnect();
  rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
});

describe("public website-comment request body limits", () => {
  it("rejects oversized comment submissions before looking up published content", async () => {
    const req = new NextRequest("http://localhost/api/v1/public/comments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "x".repeat(64 * 1024 + 1),
    });
    const response = await createComment(req);
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ errors: ["payload_too_large"] });
  });

  it("rejects oversized authenticated comment reports before comment lookup", async () => {
    const req = new NextRequest("http://localhost/api/v1/public/comments/comment-1/report", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "x".repeat(8 * 1024 + 1),
    });
    const response = await reportComment(req, { params: Promise.resolve({ commentId: "comment-1" }) });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ errors: ["payload_too_large"] });
  });
});
