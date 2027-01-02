import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  contact: vi.fn(),
  project: vi.fn(),
  createCommitment: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: { $transaction: mocks.transaction },
}));
vi.mock("@/lib/agent/identity", () => ({
  ensureCanonicalAgentIdentity: vi.fn(async () => ({ id: "alaminn-agent" })),
}));

import { createCommitment } from "@/lib/personal-intelligence/accountability-engine";

describe("accountability link and date validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({
      contact: { findUnique: mocks.contact },
      project: { findUnique: mocks.project },
      accountabilityCommitment: { create: mocks.createCommitment },
    }));
    mocks.contact.mockResolvedValue(null);
    mocks.project.mockResolvedValue(null);
  });

  it("rejects invalid dates before opening a transaction", async () => {
    await expect(createCommitment({
      userId: "owner-1",
      title: "Invalid date",
      dueAt: "not-a-date",
    })).rejects.toMatchObject({ code: "INVALID_COMMITMENT_DATE" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("does not create a commitment with a missing CRM contact", async () => {
    await expect(createCommitment({
      userId: "owner-1",
      title: "Missing contact",
      linkedContactId: "contact-missing",
      syncCrmTask: false,
    })).rejects.toMatchObject({ code: "LINKED_CONTACT_NOT_FOUND" });
    expect(mocks.createCommitment).not.toHaveBeenCalled();
  });

  it("does not create a commitment with a missing project", async () => {
    mocks.contact.mockResolvedValue({ id: "contact-1" });
    await expect(createCommitment({
      userId: "owner-1",
      title: "Missing project",
      linkedContactId: "contact-1",
      linkedProjectId: "project-missing",
      syncCrmTask: false,
    })).rejects.toMatchObject({ code: "LINKED_PROJECT_NOT_FOUND" });
    expect(mocks.createCommitment).not.toHaveBeenCalled();
  });
});
