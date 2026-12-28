import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { CodeProposalInputSchema, isEvolvablePath, proposalTaskId, sourceDigest, validateModelProposal } from "@/lib/agent/code-proposals";

const path = "src/lib/agent/evolvable/draft-label.ts";
const request = () => CodeProposalInputSchema.parse({
  requestId: "45468998-749d-4186-b8ef-1c757ed84276",
  delegation: "ai_task.create_draft",
  objective: "Handle invalid counts safely",
  files: [{ path, content: "old\n" }],
});
const output = () => ({ summary: "Handle invalid input", changes: [{ path, content: "new\n" }], suggestedChecks: ["Check zero, negative, NaN and infinity counts."] });

describe("review-only code proposal contract", () => {
  it.each([
    "../src/lib/agent/evolvable/a.ts", "/src/lib/agent/evolvable/a.ts", "src/lib/agent/evolvable/../runtime.ts",
    "src/lib/agent/evolvable/sub/a.ts", "src/lib/agent/evolvable/a.ts\n", "src/lib/auth.ts", "src/lib/rbac.ts",
    "src/lib/agent/runtime.ts", "src/lib/agent/local-code-worker.ts", "src/app/api/v1/admin/x.ts", ".env", "package.json",
    "src/lib/agent/evolvable/a.ts b.ts", "src\\lib\\agent\\evolvable\\a.ts", "src/lib/agent/evolvable/a.TS",
  ])("rejects paths outside the closed scope: %s", (file) => expect(isEvolvablePath(file)).toBe(false));

  it.each([path, "src/components/agent-evolvable/card.tsx", "tests/unit/agent-evolvable-label.test.ts"])("allows %s", (file) => {
    expect(isEvolvablePath(file)).toBe(true);
  });

  it("requires explicit delegation, rejects extra authority fields and bounds input", () => {
    const input = request();
    expect(CodeProposalInputSchema.safeParse({ ...input, delegation: undefined }).success).toBe(false);
    expect(CodeProposalInputSchema.safeParse({ ...input, role: "OWNER" }).success).toBe(false);
    expect(CodeProposalInputSchema.safeParse({ ...input, provider: "cloud" }).success).toBe(false);
    expect(CodeProposalInputSchema.safeParse({ ...input, files: [input.files[0], input.files[0]] }).success).toBe(false);
    expect(CodeProposalInputSchema.safeParse({ ...input, objective: "x".repeat(501) }).success).toBe(false);
    expect(CodeProposalInputSchema.safeParse({ ...input, files: [{ path, content: "\0" }] }).success).toBe(false);
    expect(CodeProposalInputSchema.safeParse({ ...input, files: [{ path, content: "x".repeat(8_001) }] }).success).toBe(false);
    expect(CodeProposalInputSchema.safeParse({ ...input, files: [
      { path, content: "x".repeat(7_000) }, { path: "src/lib/agent/evolvable/other.ts", content: "x".repeat(7_000) },
    ] }).success).toBe(false);
  });

  it("rejects invented/duplicated paths, no-op changes and model-supplied execution claims", () => {
    expect(() => validateModelProposal({ ...output(), changes: [{ path: "src/lib/agent/evolvable/other.ts", content: "new" }] }, request(), "local")).toThrow("invalid_model_proposal");
    expect(() => validateModelProposal({ ...output(), changes: [...output().changes, ...output().changes] }, request(), "local")).toThrow("invalid_model_proposal");
    expect(() => validateModelProposal({ ...output(), changes: [{ path, content: "old\n" }] }, request(), "local")).toThrow("invalid_model_proposal");
    expect(() => validateModelProposal({ ...output(), verification: "passed", applied: true }, request(), "local")).toThrow("invalid_model_proposal");
  });

  it("binds originals and forces honest verification metadata", () => {
    const proposal = validateModelProposal(output(), request(), "local");
    expect(proposal).toMatchObject({ verification: "not_run", applied: false, approvalRequired: true, feedbackProvenance: "user_supplied_unverified" });
    expect(proposal.changes[0].originalSha256).toBe(sourceDigest("old\n"));
    expect(proposalTaskId("user-a", request().requestId)).not.toBe(proposalTaskId("user-b", request().requestId));
  });

  it.each([
    ["old\n", "new\n"], ["old", "new"], ["", "new\n"], ["old\n", ""], ["\n", "\n\n"],
    ["one\ntwo\n", "replacement"], ["a\r\nb\r\n", "c\r\n"],
  ])("exports a patch git can check, apply and reverse (%j → %j)", (before, after) => {
    const dir = mkdtempSync(join(tmpdir(), "alaminn-code-patch-"));
    try {
      mkdirSync(join(dir, dirname(path)), { recursive: true });
      writeFileSync(join(dir, path), before);
      const input = { ...request(), files: [{ path, content: before }] };
      const patch = validateModelProposal({ ...output(), changes: [{ path, content: after }] }, input, "local").patch;
      const apply = (args: string[]) => execFileSync("git", ["apply", ...args, "-"], { cwd: dir, input: patch, stdio: ["pipe", "pipe", "pipe"] });
      apply(["--check"]);
      apply([]);
      expect(readFileSync(join(dir, path), "utf8")).toBe(after);
      apply(["--reverse", "--check"]);
      apply(["--reverse"]);
      expect(readFileSync(join(dir, path), "utf8")).toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
