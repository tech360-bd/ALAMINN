import { createHash, randomUUID } from "node:crypto";
import { ensureCanonicalAgentIdentity } from "./identity";
import { db } from "@/lib/db";
import { redactSensitiveText } from "@/lib/security/conversation-redaction";

/**
 * Persistent, explicitly user-approved Agent memory.
 *
 * Memory is private to its owner, scoped to the canonical Agent, bounded, and
 * never inferred automatically from conversation text. Callers must pass a
 * user ID obtained from the authenticated server session.
 */
export const MAX_AGENT_MEMORIES_PER_USER = 100;
export const MAX_AGENT_MEMORY_CONTENT_LENGTH = 2_000;

export type AgentMemory = {
  id: string;
  title: string;
  content: string;
  source: string;
  createdAt: Date;
  updatedAt: Date;
};

const selectMemory = {
  id: true,
  title: true,
  content: true,
  source: true,
  createdAt: true,
  updatedAt: true,
} as const;

function normalizeMemoryText(input: string): string {
  return redactSensitiveText(input.trim().replace(/\r\n?/g, "\n"));
}

function redactedMemory(memory: AgentMemory): AgentMemory {
  return {
    ...memory,
    title: redactSensitiveText(memory.title),
    content: redactSensitiveText(memory.content),
    source: redactSensitiveText(memory.source),
  };
}

function invalidMemoryError(message: string): Error {
  return Object.assign(new Error(message), { code: "INVALID_AGENT_MEMORY" });
}

async function getOrCreateAgentIdentity() {
  return ensureCanonicalAgentIdentity();
}

export async function listAgentMemories(userId: string, limit = 100): Promise<AgentMemory[]> {
  const agent = await getOrCreateAgentIdentity();
  if (agent.status !== "active") return [];
  const take = Number.isInteger(limit) ? Math.max(1, Math.min(limit, MAX_AGENT_MEMORIES_PER_USER)) : MAX_AGENT_MEMORIES_PER_USER;
  const memories = await db.agentMemoryRecord.findMany({
    where: { userId, agentIdentityId: agent.id },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take,
    select: selectMemory,
  });
  return memories.map(redactedMemory);
}

export async function saveAgentMemory(input: {
  userId: string;
  title: string;
  content: string;
  source?: string;
}): Promise<AgentMemory> {
  const title = normalizeMemoryText(input.title);
  const content = normalizeMemoryText(input.content);
  const source = normalizeMemoryText(input.source ?? "user");
  if (!input.userId.trim()) throw invalidMemoryError("An authenticated owner is required.");
  if (title.length < 1 || title.length > 120) throw invalidMemoryError("Memory title must be between 1 and 120 characters.");
  if (content.length < 1 || content.length > MAX_AGENT_MEMORY_CONTENT_LENGTH) {
    throw invalidMemoryError(`Memory content must be between 1 and ${MAX_AGENT_MEMORY_CONTENT_LENGTH} characters.`);
  }
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._:/-]{0,39}$/u.test(source)) {
    throw invalidMemoryError("Memory source must be a short label.");
  }

  const agent = await getOrCreateAgentIdentity();
  if (agent.status !== "active") throw Object.assign(new Error("The Agent is disabled."), { code: "AGENT_DISABLED" });
  const id = `mem_${createHash("sha256").update(`${input.userId}\0${randomUUID()}`).digest("hex").slice(0, 32)}`;
  const memory = await db.$transaction(async (tx) => {
    const existingCount = await tx.agentMemoryRecord.count({ where: { userId: input.userId, agentIdentityId: agent.id } });
    if (existingCount >= MAX_AGENT_MEMORIES_PER_USER) throw Object.assign(new Error("Agent memory limit reached."), { code: "AGENT_MEMORY_LIMIT" });
    return tx.agentMemoryRecord.create({
      data: { id, userId: input.userId, agentIdentityId: agent.id, title, content, source },
      select: selectMemory,
    });
  });
  return memory;
}

export async function deleteAgentMemory(userId: string, memoryId: string): Promise<boolean> {
  if (!memoryId || memoryId.length > 191) return false;
  const deleted = await db.agentMemoryRecord.deleteMany({ where: { id: memoryId, userId } });
  return deleted.count === 1;
}

/**
 * Select relevant stored facts deterministically. No external content is ever
 * promoted to durable memory and retrieval does not make a provider request.
 */
export async function retrieveAgentMemories(userId: string, query: string, limit = 5): Promise<AgentMemory[]> {
  const memories = await listAgentMemories(userId, MAX_AGENT_MEMORIES_PER_USER);
  const terms = [...new Set(normalizeMemoryText(query).toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])];
  const ranked = memories.map((memory, index) => {
    const haystack = `${memory.title}\n${memory.content}`.toLocaleLowerCase();
    const score = terms.reduce((total, term) => total + (haystack.includes(term) ? Math.min(3, haystack.split(term).length - 1) : 0), 0);
    return { memory, index, score };
  }).filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.memory.updatedAt.getTime() - a.memory.updatedAt.getTime() || a.index - b.index)
    .slice(0, Math.max(1, Math.min(Number.isInteger(limit) ? limit : 5, 10)));
  return ranked.map(({ memory }) => memory);
}
