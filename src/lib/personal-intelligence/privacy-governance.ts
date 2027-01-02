/**
 * Privacy, Export & Policy Deletion Governance (P6 & Acceptance #13)
 * ==================================================================
 * Enables the authenticated owner to:
 *  1. Export a complete, decrypted JSON bundle of their Personal Intelligence
 *     records (structured memories, legacy agent memories, private knowledge docs,
 *     meeting transcripts/summaries, commitments, and MCP credential metadata).
 *  2. Execute policy-compliant right-to-erasure across their Personal Intelligence
 *     data without touching shared ALAMINN system tables or other users' data.
 */

import { db } from "@/lib/db";
import { listPersonalMemories } from "./memory-engine";
import { listMeetings } from "./meeting-intelligence";
import { listCommitments } from "./accountability-engine";
import { listMcpCredentials } from "./mcp-server";
import { listAgentMemories } from "@/lib/agent/memory";
import { listAgentKnowledgeDocuments } from "@/lib/agent/knowledge";

export async function exportPersonalIntelligenceBundle(userId: string) {
  const [
    personalMemories,
    legacyMemories,
    knowledgeDocuments,
    meetings,
    commitments,
    mcpCredentials,
  ] = await Promise.all([
    listPersonalMemories({ userId, includeDeleted: false, limit: 200 }),
    listAgentMemories(userId, 100),
    listAgentKnowledgeDocuments(userId),
    listMeetings({ userId, limit: 100 }),
    listCommitments({ userId, limit: 200 }),
    listMcpCredentials(userId),
  ]);

  return {
    schemaVersion: "alaminn.personal-intelligence.export.v1",
    exportedAt: new Date().toISOString(),
    ownerUserId: userId,
    canonicalAgentId: "alaminn-agent",
    counts: {
      personalMemories: personalMemories.length,
      legacyMemories: legacyMemories.length,
      knowledgeDocuments: knowledgeDocuments.length,
      meetings: meetings.length,
      commitments: commitments.length,
      mcpCredentials: mcpCredentials.length,
    },
    data: {
      personalMemories,
      legacyMemories,
      knowledgeDocuments,
      meetings,
      commitments,
      mcpCredentials,
    },
  };
}

export async function purgePersonalIntelligenceData(input: {
  userId: string;
  confirmPhrase: string;
}) {
  if (input.confirmPhrase !== "DELETE_MY_PERSONAL_INTELLIGENCE") {
    throw new Error("Exact confirmation phrase `DELETE_MY_PERSONAL_INTELLIGENCE` is required.");
  }

  const [deletedMemories, deletedLegacyMemories, deletedKnowledgeDocuments, deletedMeetings, deletedCommitments, revokedMcp, revokedCompanions] =
    await db.$transaction([
      db.personalMemoryItem.deleteMany({ where: { userId: input.userId } }),
      db.agentMemoryRecord.deleteMany({ where: { userId: input.userId } }),
      db.agentKnowledgeDocument.deleteMany({ where: { userId: input.userId } }),
      db.meetingSession.deleteMany({ where: { userId: input.userId } }),
      db.accountabilityCommitment.deleteMany({ where: { userId: input.userId } }),
      db.mcpClientCredential.updateMany({
        where: { userId: input.userId, status: "active" },
        data: { status: "revoked", revokedAt: new Date() },
      }),
      db.companionDeviceCredential.updateMany({
        where: { userId: input.userId, status: { not: "revoked" } },
        data: { status: "revoked", revokedAt: new Date(), pairingCodeDigest: null },
      }),
    ]);

  return {
    deletedPersonalMemories: deletedMemories.count,
    deletedLegacyMemories: deletedLegacyMemories.count,
    deletedKnowledgeDocuments: deletedKnowledgeDocuments.count,
    deletedMeetings: deletedMeetings.count,
    deletedCommitments: deletedCommitments.count,
    revokedMcpCredentials: revokedMcp.count,
    revokedCompanionDevices: revokedCompanions.count,
    purgedAt: new Date().toISOString(),
  };
}
