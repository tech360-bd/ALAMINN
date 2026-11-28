import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";

const { isolatedDbPath } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const file = execFileSync(process.execPath, ["tests/fixtures/init-sqlite.mjs"], {
    encoding: "utf8",
  }).trim();
  process.env.DATABASE_URL = `file:${file}`;
  return { isolatedDbPath: file };
});

vi.mock("@/lib/auth", () => ({
  getSessionFromRequest: vi.fn(async () => null),
}));

import { db } from "@/lib/db";
import { getSessionFromRequest, type Session } from "@/lib/auth";
import { POST as submitPost } from "@/app/api/v1/english-learning/practice-tests/[slug]/submit/route";

describe("English-learning practice-test submission ownership", () => {
  const enrollmentIds: string[] = [];
  const courseIds: string[] = [];
  const testIds: string[] = [];
  const userIds: string[] = [];

  afterAll(async () => {
    await db.englishLearningEnrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
    await db.englishLearningPracticeTest.deleteMany({ where: { id: { in: testIds } } });
    await db.englishLearningCourse.deleteMany({ where: { id: { in: courseIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
    rmSync(dirname(isolatedDbPath), { recursive: true, force: true });
  });

  it("prevents anonymous and cross-user submissions from mutating another user's progress while preserving owner and anonymous flows", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const ownerId = `owner-${suffix}`;
    const otherUserId = `other-${suffix}`;
    const ownerSessionId = `el-owner-${suffix}`;
    const anonymousSessionId = `el-anon-${suffix}`;
    userIds.push(ownerId, otherUserId);

    await db.user.create({ data: { id: ownerId, email: `${ownerId}@example.invalid`, name: "Owner" } });
    await db.user.create({ data: { id: otherUserId, email: `${otherUserId}@example.invalid`, name: "Other user" } });

    const course = await db.englishLearningCourse.create({
      data: { slug: `submission-ownership-${suffix}`, title: "Ownership regression fixture", isPublished: true },
    });
    courseIds.push(course.id);
    const test = await db.englishLearningPracticeTest.create({
      data: { slug: `submission-ownership-${suffix}`, title: "Ownership regression test", isPublished: true },
    });
    testIds.push(test.id);
    const question = await db.englishLearningQuestion.create({
      data: {
        testId: test.id,
        questionText: "Choose the correct answer.",
        options: ["A", "B"],
        correctAnswer: "A",
        points: 1,
      },
    });

    const ownerEnrollment = await db.englishLearningEnrollment.create({
      data: { sessionId: ownerSessionId, courseId: course.id, userId: ownerId },
    });
    const anonymousEnrollment = await db.englishLearningEnrollment.create({
      data: { sessionId: anonymousSessionId, courseId: course.id },
    });
    enrollmentIds.push(ownerEnrollment.id, anonymousEnrollment.id);

    for (const enrollment of [ownerEnrollment, anonymousEnrollment]) {
      await db.englishLearningProgress.create({
        data: {
          enrollmentId: enrollment.id,
          testId: test.id,
          status: "in-progress",
          scorePercent: 20,
          attemptsCount: 1,
        },
      });
    }

    const submit = (sessionId: string, callerIp: string) => submitPost(
      new NextRequest(`http://localhost/api/v1/english-learning/practice-tests/${test.slug}/submit`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": callerIp,
        },
        body: JSON.stringify({ sessionId, answers: [{ questionId: question.id, answer: "A" }] }),
      }),
      { params: Promise.resolve({ slug: test.slug }) },
    );
    const mockedSession = vi.mocked(getSessionFromRequest);

    mockedSession.mockResolvedValue(null);
    const anonymousAttemptAgainstOwnedEnrollment = await submit(ownerSessionId, "203.0.113.11");
    expect(anonymousAttemptAgainstOwnedEnrollment.status).toBe(200);
    expect(await db.englishLearningProgress.findFirst({ where: { enrollmentId: ownerEnrollment.id, testId: test.id } }))
      .toMatchObject({ scorePercent: 20, attemptsCount: 1, status: "in-progress" });

    mockedSession.mockResolvedValue({
      userId: otherUserId,
      role: "OWNER",
      email: `${otherUserId}@example.invalid`,
      name: "Other user",
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    } satisfies Session);
    const crossUserAttempt = await submit(ownerSessionId, "203.0.113.12");
    expect(crossUserAttempt.status).toBe(200);
    expect(await db.englishLearningProgress.findFirst({ where: { enrollmentId: ownerEnrollment.id, testId: test.id } }))
      .toMatchObject({ scorePercent: 20, attemptsCount: 1, status: "in-progress" });

    mockedSession.mockResolvedValue({
      userId: ownerId,
      role: "OWNER",
      email: `${ownerId}@example.invalid`,
      name: "Owner",
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    } satisfies Session);
    expect((await submit(ownerSessionId, "203.0.113.13")).status).toBe(200);
    expect(await db.englishLearningProgress.findFirst({ where: { enrollmentId: ownerEnrollment.id, testId: test.id } }))
      .toMatchObject({ scorePercent: 100, attemptsCount: 2, status: "completed" });

    mockedSession.mockResolvedValue(null);
    expect((await submit(anonymousSessionId, "203.0.113.14")).status).toBe(200);
    expect(await db.englishLearningProgress.findFirst({ where: { enrollmentId: anonymousEnrollment.id, testId: test.id } }))
      .toMatchObject({ scorePercent: 100, attemptsCount: 2, status: "completed" });

    const wrongAnonymousSession = await submit(`el-other-${suffix}`, "203.0.113.15");
    expect(wrongAnonymousSession.status).toBe(200);
    expect(await db.englishLearningProgress.findFirst({ where: { enrollmentId: anonymousEnrollment.id, testId: test.id } }))
      .toMatchObject({ scorePercent: 100, attemptsCount: 2, status: "completed" });
  });
});
