import { db } from "@/lib/db";
import { generateLocalCodeProposal } from "./local-code-worker";
import { CODE_PROPOSAL_WORKFLOW, CodeProposalError, proposalTaskId, sourceDigest, type CodeProposalInput, type CodeProposal } from "./code-proposals";


/**
 * The only delegated mutation in this slice: save a review-only AI task draft.
 * No workflow job, approval, filesystem access, shell, role grant, or deployment.
 * Audit and draft are committed together, or neither is committed.
 */
export async function createCodeProposalDraft(input: {
  userId: string;
  request: CodeProposalInput;
  signal?: AbortSignal;
  reauthorize: () => Promise<void>;
}): Promise<{ taskId: string; proposal: CodeProposal; replayed: boolean }> {
  if (!input.userId || input.request.delegation !== "ai_task.create_draft") {
    throw new CodeProposalError("code_proposal_forbidden", 403);
  }
  const id = proposalTaskId(input.userId, input.request.requestId);
  const fingerprint = JSON.stringify({ inputSha256: sourceDigest(JSON.stringify(input.request)) });
  const findExisting = async () => {
    const existing = await db.aiTask.findUnique({ where: { id } });
    if (!existing) return null;
    if (existing.requesterId !== input.userId || existing.workflow !== CODE_PROPOSAL_WORKFLOW || existing.prompt !== fingerprint) {
      throw new CodeProposalError("code_proposal_request_conflict", 409);
    }
    if (!existing.result) throw new CodeProposalError("code_proposal_result_unavailable", 409);
    return { taskId: existing.id, proposal: JSON.parse(existing.result) as CodeProposal, replayed: true };
  };
  const existing = await findExisting();
  if (existing) return existing;

  const proposal = await generateLocalCodeProposal(input.request, input.signal);
  if (input.signal?.aborted) throw new CodeProposalError("code_proposal_cancelled", 499);
  // Inference can take two minutes: a revoked session/permission must not write.
  await input.reauthorize();
  if (input.signal?.aborted) throw new CodeProposalError("code_proposal_cancelled", 499);
  try {
    await db.$transaction(async (tx) => {
      await tx.aiTask.create({
        data: {
          id,
          requesterId: input.userId,
          workflow: CODE_PROPOSAL_WORKFLOW,
          objective: input.request.objective,
          prompt: fingerprint,
          sensitivity: "confidential",
          outputFormat: "json",
          approvalRequired: true,
          status: "draft",
          result: JSON.stringify(proposal),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: input.userId,
          action: "agent.code_proposal.draft_created",
          resource: "AiTask",
          resourceId: id,
          meta: JSON.stringify({
            delegation: "ai_task.create_draft",
            provider: proposal.provider,
            model: proposal.model,
            changedFileCount: proposal.changes.length,
            verification: "not_run",
            applied: false,
          }),
        },
      });
    });
  } catch (error) {
    // Another process may have committed this exact request. Never create a second task.
    if ((error as { code?: string })?.code === "P2002") {
      const replay = await findExisting();
      if (replay) return replay;
    }
    throw error;
  }
  return { taskId: id, proposal, replayed: false };
}
