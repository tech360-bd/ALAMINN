import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { ensureCanonicalAgentIdentity } from "./identity";
import { redactSensitiveText } from "@/lib/security/conversation-redaction";

/** Explicitly added reference material, separate from conversational memory. */
export const MAX_AGENT_KNOWLEDGE_DOCUMENTS = 50;
export const MIN_AGENT_KNOWLEDGE_CONTENT_LENGTH = 20;
export const MAX_AGENT_KNOWLEDGE_CONTENT_LENGTH = 20_000;
export const MAX_AGENT_KNOWLEDGE_RESULTS = 4;
export const MAX_AGENT_KNOWLEDGE_EXCERPT_LENGTH = 1_400;

export type AgentKnowledgeDocument = {
  id: string;
  title: string;
  sourceLabel: string;
  language: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
};

export type AgentKnowledgeMatch = Pick<AgentKnowledgeDocument, "id" | "title" | "sourceLabel" | "language"> & {
  excerpt: string;
};

type AgentKnowledgeCandidate = Pick<AgentKnowledgeDocument, "id" | "title" | "sourceLabel" | "language" | "content" | "updatedAt">;

const selectDocument = {
  id: true,
  title: true,
  sourceLabel: true,
  language: true,
  content: true,
  createdAt: true,
  updatedAt: true,
} as const;

function normalizedText(input: string): string {
  return input.trim().replace(/\r\n?/g, "\n");
}

function redactedDocument<T extends { title: string; sourceLabel: string; content?: string; excerpt?: string }>(document: T): T {
  return {
    ...document,
    title: redactSensitiveText(document.title),
    sourceLabel: redactSensitiveText(document.sourceLabel),
    ...(document.content !== undefined ? { content: redactSensitiveText(document.content) } : {}),
    ...(document.excerpt !== undefined ? { excerpt: redactSensitiveText(document.excerpt) } : {}),
  };
}

function invalidKnowledgeError(message: string): Error {
  return Object.assign(new Error(message), { code: "INVALID_AGENT_KNOWLEDGE" });
}

function validateTitle(title: string): string {
  const normalized = normalizedText(title);
  if (normalized.length < 1 || normalized.length > 160) {
    throw invalidKnowledgeError("Knowledge title must be between 1 and 160 characters.");
  }
  return redactSensitiveText(normalized);
}

function validateContent(content: string): string {
  const normalized = normalizedText(content);
  if (normalized.length < MIN_AGENT_KNOWLEDGE_CONTENT_LENGTH || normalized.length > MAX_AGENT_KNOWLEDGE_CONTENT_LENGTH) {
    throw invalidKnowledgeError(`Knowledge content must be between ${MIN_AGENT_KNOWLEDGE_CONTENT_LENGTH} and ${MAX_AGENT_KNOWLEDGE_CONTENT_LENGTH} characters.`);
  }
  return redactSensitiveText(normalized);
}

function validateSourceLabel(sourceLabel: string): string {
  const normalized = normalizedText(sourceLabel);
  if (normalized.length < 1 || normalized.length > 120 || /[\u0000-\u001f\u007f]/u.test(normalized)) {
    throw invalidKnowledgeError("Knowledge source label must be a short, printable label.");
  }
  return redactSensitiveText(normalized);
}

function validateLanguage(language: string): string {
  const normalized = normalizedText(language);
  if (normalized.length > 16 || !/^(?:und|[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*)$/u.test(normalized)) {
    throw invalidKnowledgeError("Knowledge language must be a short language tag such as en or bn.");
  }
  return normalized;
}

async function activeAgent() {
  const agent = await ensureCanonicalAgentIdentity();
  if (agent.status !== "active") {
    throw Object.assign(new Error("The canonical Agent is disabled."), { code: "AGENT_DISABLED" });
  }
  return agent;
}

export async function listAgentKnowledgeDocuments(userId: string) {
  if (!userId.trim()) throw invalidKnowledgeError("An authenticated owner is required.");
  const agent = await activeAgent();
  const documents = await db.agentKnowledgeDocument.findMany({
    where: { userId, agentIdentityId: agent.id },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: MAX_AGENT_KNOWLEDGE_DOCUMENTS,
    select: { id: true, title: true, sourceLabel: true, language: true, createdAt: true, updatedAt: true },
  });
  return documents.map((document) => redactedDocument(document));
}

export async function getAgentKnowledgeDocument(userId: string, documentId: string): Promise<AgentKnowledgeDocument | null> {
  if (!userId.trim() || !documentId || documentId.length > 191) return null;
  const agent = await activeAgent();
  const document = await db.agentKnowledgeDocument.findFirst({
    where: { id: documentId, userId, agentIdentityId: agent.id },
    select: selectDocument,
  });
  return document ? redactedDocument(document) : null;
}

export async function createAgentKnowledgeDocument(input: {
  userId: string;
  title: string;
  content: string;
  sourceLabel?: string;
  language?: string;
}): Promise<AgentKnowledgeDocument> {
  if (!input.userId.trim()) throw invalidKnowledgeError("An authenticated owner is required.");
  const title = validateTitle(input.title);
  const content = validateContent(input.content);
  const sourceLabel = validateSourceLabel(input.sourceLabel ?? "User provided");
  const language = validateLanguage(input.language ?? "und");
  const agent = await activeAgent();
  const id = `akd_${randomUUID().replaceAll("-", "")}`;
  return db.$transaction(async (tx) => {
    const count = await tx.agentKnowledgeDocument.count({ where: { userId: input.userId, agentIdentityId: agent.id } });
    if (count >= MAX_AGENT_KNOWLEDGE_DOCUMENTS) {
      throw Object.assign(new Error("Agent knowledge document limit reached."), { code: "AGENT_KNOWLEDGE_LIMIT" });
    }
    return tx.agentKnowledgeDocument.create({
      data: { id, userId: input.userId, agentIdentityId: agent.id, title, content, sourceLabel, language },
      select: selectDocument,
    });
  });
}

export async function updateAgentKnowledgeDocument(input: {
  userId: string;
  documentId: string;
  title?: string;
  content?: string;
  sourceLabel?: string;
  language?: string;
}): Promise<AgentKnowledgeDocument | null> {
  if (!input.userId.trim() || !input.documentId || input.documentId.length > 191) return null;
  const agent = await activeAgent();
  const data = {
    ...(input.title !== undefined ? { title: validateTitle(input.title) } : {}),
    ...(input.content !== undefined ? { content: validateContent(input.content) } : {}),
    ...(input.sourceLabel !== undefined ? { sourceLabel: validateSourceLabel(input.sourceLabel) } : {}),
    ...(input.language !== undefined ? { language: validateLanguage(input.language) } : {}),
  };
  if (Object.keys(data).length === 0) throw invalidKnowledgeError("Provide at least one knowledge field to update.");
  const updated = await db.agentKnowledgeDocument.updateMany({
    where: { id: input.documentId, userId: input.userId, agentIdentityId: agent.id },
    data,
  });
  if (updated.count !== 1) return null;
  const document = await db.agentKnowledgeDocument.findFirst({
    where: { id: input.documentId, userId: input.userId, agentIdentityId: agent.id },
    select: selectDocument,
  });
  return document ? redactedDocument(document) : null;
}

export async function deleteAgentKnowledgeDocument(userId: string, documentId: string): Promise<boolean> {
  if (!userId.trim() || !documentId || documentId.length > 191) return false;
  const agent = await activeAgent();
  const deleted = await db.agentKnowledgeDocument.deleteMany({
    where: { id: documentId, userId, agentIdentityId: agent.id },
  });
  return deleted.count === 1;
}

function queryTerms(query: string): string[] {
  const terms = normalizedText(query).toLocaleLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  return [...new Set(terms)].slice(0, 20);
}

function termOccurrences(haystack: string, term: string, maximum = 4): number {
  let count = 0;
  let from = 0;
  while (count < maximum) {
    const index = haystack.indexOf(term, from);
    if (index < 0) break;
    count++;
    from = index + term.length;
  }
  return count;
}

function relevance(candidate: Pick<AgentKnowledgeCandidate, "title" | "content">, query: string, terms: string[]): number {
  const title = candidate.title.toLocaleLowerCase();
  const content = candidate.content.toLocaleLowerCase();
  let score = 0;
  for (const term of terms) {
    score += Math.min(3, termOccurrences(title, term)) * 3;
    score += Math.min(3, termOccurrences(content, term));
  }
  const phrase = normalizedText(query).toLocaleLowerCase();
  if (phrase.length >= 6) {
    if (title.includes(phrase)) score += 6;
    else if (content.includes(phrase)) score += 4;
  }
  return score;
}

function excerptFor(content: string, terms: string[]): string {
  const trimmed = normalizedText(content);
  if (trimmed.length <= MAX_AGENT_KNOWLEDGE_EXCERPT_LENGTH) return trimmed;
  const paragraphs = trimmed.split(/\n{2,}/u).map((paragraph) => paragraph.trim()).filter(Boolean);
  const rankedParagraphs = paragraphs.map((paragraph, index) => ({
    paragraph,
    index,
    score: terms.reduce((total, term) => total + Math.min(4, termOccurrences(paragraph.toLocaleLowerCase(), term)), 0),
  })).sort((a, b) => b.score - a.score || a.index - b.index);
  const best = rankedParagraphs[0]?.paragraph ?? trimmed;
  if (best.length <= MAX_AGENT_KNOWLEDGE_EXCERPT_LENGTH) return best;
  const lower = best.toLocaleLowerCase();
  const firstMatch = terms.map((term) => lower.indexOf(term)).filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? 0;
  const halfWindow = Math.floor(MAX_AGENT_KNOWLEDGE_EXCERPT_LENGTH / 2);
  let start = Math.max(0, firstMatch - halfWindow);
  if (start + MAX_AGENT_KNOWLEDGE_EXCERPT_LENGTH > best.length) start = best.length - MAX_AGENT_KNOWLEDGE_EXCERPT_LENGTH;
  const snippet = best.slice(start, start + MAX_AGENT_KNOWLEDGE_EXCERPT_LENGTH).trim();
  return `${start > 0 ? "…" : ""}${snippet}${start + snippet.length < best.length ? "…" : ""}`;
}

/** Deterministic English/Bangla lexical ranking over private, persisted documents. */
export function rankAgentKnowledgeDocuments(
  documents: AgentKnowledgeCandidate[],
  query: string,
  limit = MAX_AGENT_KNOWLEDGE_RESULTS,
): AgentKnowledgeMatch[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return [];
  return documents.map((document, index) => ({
    document,
    index,
    score: relevance(document, query, terms),
  })).filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.document.updatedAt.getTime() - a.document.updatedAt.getTime() || a.index - b.index)
    .slice(0, Math.max(1, Math.min(Number.isInteger(limit) ? limit : MAX_AGENT_KNOWLEDGE_RESULTS, 8)))
    .map(({ document }) => redactedDocument({
      id: document.id,
      title: document.title,
      sourceLabel: document.sourceLabel,
      language: document.language,
      excerpt: excerptFor(document.content, terms),
    }));
}

/** Retrieve only the current owner's documents; there is no shared or global fallback. */
export async function retrieveAgentKnowledge(userId: string, query: string, limit = MAX_AGENT_KNOWLEDGE_RESULTS): Promise<AgentKnowledgeMatch[]> {
  if (!userId.trim() || queryTerms(query).length === 0) return [];
  const agent = await activeAgent();
  const documents = await db.agentKnowledgeDocument.findMany({
    where: { userId, agentIdentityId: agent.id },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: MAX_AGENT_KNOWLEDGE_DOCUMENTS,
    select: { id: true, title: true, sourceLabel: true, language: true, content: true, updatedAt: true },
  });
  return rankAgentKnowledgeDocuments(documents.map((document) => redactedDocument(document)), query, limit);
}
