"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive, Bot, Loader2, Pencil, Plus, Search, Send, Square, Trash2, User,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader, ErrorState } from "@/components/admin/page-primitives";
import { adminFetch } from "@/components/admin/lib";
import { getCanonicalAgentWorkflows } from "@/lib/agent/workflows";
import { cn } from "@/lib/utils";

type Conversation = {
  id: string;
  title: string;
  provider: string;
  model: string;
  archived: boolean;
  agentIdentityId: string | null;
  capability: "general" | "maya" | "jara";
  updatedAt: string;
};
type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  provider: string | null;
  model: string | null;
  error: string | null;
  executionId?: string | null;
  toolSources?: Array<{ title: string; url: string }> | null;
  createdAt: string;
};
type AgentMemory = { id: string; title: string; content: string; source: string; createdAt: string; updatedAt: string };
type AgentKnowledgeDocument = { id: string; title: string; sourceLabel: string; language: string; createdAt: string; updatedAt: string };
type AgentKnowledgeDocumentContent = AgentKnowledgeDocument & { content: string };
type WorkflowTask = {
  id: string;
  workflow: string;
  objective: string;
  capability: "general" | "maya" | "jara";
  status: string;
  approvalRequired: boolean;
  result: string | null;
  createdAt: string;
  completedAt: string | null;
};

export default function AiChatPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [memories, setMemories] = useState<AgentMemory[]>([]);
  const [knowledgeDocuments, setKnowledgeDocuments] = useState<AgentKnowledgeDocument[]>([]);
  const [workflowTasks, setWorkflowTasks] = useState<WorkflowTask[]>([]);
  const [workflowId, setWorkflowId] = useState("");
  const [workflowObjective, setWorkflowObjective] = useState("");
  const [workflowPrompt, setWorkflowPrompt] = useState("");
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [memoryTitle, setMemoryTitle] = useState("");
  const [memoryContent, setMemoryContent] = useState("");
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);
  const [knowledgeTitle, setKnowledgeTitle] = useState("");
  const [knowledgeSource, setKnowledgeSource] = useState("User provided");
  const [knowledgeLanguage, setKnowledgeLanguage] = useState("und");
  const [knowledgeContent, setKnowledgeContent] = useState("");
  const [knowledgeEditingId, setKnowledgeEditingId] = useState<string | null>(null);
  const [knowledgeBusy, setKnowledgeBusy] = useState(false);
  const [knowledgeError, setKnowledgeError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [search, setSearch] = useState("");
  const [input, setInput] = useState("");
  const [provider, setProvider] = useState("auto");
  const [model, setModel] = useState("");
  const [capability, setCapability] = useState<"general" | "maya" | "jara">("general");
  const [streaming, setStreaming] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const availableWorkflows = getCanonicalAgentWorkflows(capability);
  const selectedWorkflowId = availableWorkflows.some((workflow) => workflow.id === workflowId)
    ? workflowId
    : availableWorkflows[0]?.id ?? "";

  const loadConversations = useCallback(async (q = "") => {
    try {
      const env = await adminFetch<{ conversations: Conversation[] }>(
        `/api/v1/admin/ai-chat/conversations${q ? `?q=${encodeURIComponent(q)}` : ""}`
      );
      setConversations(env.data.conversations);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load conversations.");
    }
  }, []);

  const loadMemories = useCallback(async () => {
    try {
      const env = await adminFetch<{ memories: AgentMemory[] }>("/api/v1/admin/ai-chat/memories");
      setMemories(env.data.memories);
      setMemoryError(null);
    } catch (e) {
      setMemoryError(e instanceof Error ? e.message : "Unable to load saved memories.");
    }
  }, []);

  const loadKnowledgeDocuments = useCallback(async () => {
    try {
      const env = await adminFetch<{ documents: AgentKnowledgeDocument[] }>("/api/v1/admin/ai-chat/knowledge");
      setKnowledgeDocuments(env.data.documents);
      setKnowledgeError(null);
    } catch (e) {
      setKnowledgeError(e instanceof Error ? e.message : "Unable to load private knowledge documents.");
    }
  }, []);

  function resetKnowledgeForm() {
    setKnowledgeTitle("");
    setKnowledgeSource("User provided");
    setKnowledgeLanguage("und");
    setKnowledgeContent("");
    setKnowledgeEditingId(null);
  }

  async function saveKnowledgeDocument() {
    if (!knowledgeTitle.trim() || !knowledgeContent.trim() || knowledgeBusy) return;
    setKnowledgeBusy(true);
    setKnowledgeError(null);
    try {
      const editingId = knowledgeEditingId;
      const path = editingId
        ? `/api/v1/admin/ai-chat/knowledge/${encodeURIComponent(editingId)}`
        : "/api/v1/admin/ai-chat/knowledge";
      const saved = await adminFetch<{ document: AgentKnowledgeDocumentContent }>(path, {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify({
          title: knowledgeTitle,
          sourceLabel: knowledgeSource,
          language: knowledgeLanguage,
          content: knowledgeContent,
        }),
      });
      const document = saved.data.document;
      const summary: AgentKnowledgeDocument = {
        id: document.id,
        title: document.title,
        sourceLabel: document.sourceLabel,
        language: document.language,
        createdAt: document.createdAt,
        updatedAt: document.updatedAt,
      };
      setKnowledgeDocuments((current) => editingId
        ? current.map((item) => item.id === document.id ? summary : item)
        : [summary, ...current.filter((item) => item.id !== document.id)]);
      resetKnowledgeForm();
    } catch (e) {
      setKnowledgeError(e instanceof Error ? e.message : "Unable to save the knowledge document.");
    } finally {
      setKnowledgeBusy(false);
    }
  }

  async function editKnowledgeDocument(id: string) {
    setKnowledgeBusy(true);
    setKnowledgeError(null);
    try {
      const env = await adminFetch<{ document: AgentKnowledgeDocumentContent }>(`/api/v1/admin/ai-chat/knowledge/${encodeURIComponent(id)}`);
      setKnowledgeTitle(env.data.document.title);
      setKnowledgeSource(env.data.document.sourceLabel);
      setKnowledgeLanguage(env.data.document.language);
      setKnowledgeContent(env.data.document.content);
      setKnowledgeEditingId(id);
    } catch (e) {
      setKnowledgeError(e instanceof Error ? e.message : "Unable to load the knowledge document.");
    } finally {
      setKnowledgeBusy(false);
    }
  }

  async function removeKnowledgeDocument(id: string) {
    setKnowledgeBusy(true);
    setKnowledgeError(null);
    try {
      await adminFetch(`/api/v1/admin/ai-chat/knowledge/${encodeURIComponent(id)}`, { method: "DELETE" });
      setKnowledgeDocuments((current) => current.filter((document) => document.id !== id));
      if (knowledgeEditingId === id) resetKnowledgeForm();
    } catch (e) {
      setKnowledgeError(e instanceof Error ? e.message : "Unable to delete the knowledge document.");
    } finally {
      setKnowledgeBusy(false);
    }
  }

  async function saveMemory() {
    if (!memoryTitle.trim() || !memoryContent.trim() || memoryBusy) return;
    setMemoryBusy(true);
    setMemoryError(null);
    try {
      const env = await adminFetch<{ memory: AgentMemory }>("/api/v1/admin/ai-chat/memories", {
        method: "POST",
        body: JSON.stringify({ title: memoryTitle, content: memoryContent }),
      });
      setMemories((current) => [env.data.memory, ...current]);
      setMemoryTitle("");
      setMemoryContent("");
    } catch (e) {
      setMemoryError(e instanceof Error ? e.message : "Unable to save memory.");
    } finally {
      setMemoryBusy(false);
    }
  }

  async function removeMemory(id: string) {
    setMemoryBusy(true);
    setMemoryError(null);
    try {
      await adminFetch(`/api/v1/admin/ai-chat/memories/${encodeURIComponent(id)}`, { method: "DELETE" });
      setMemories((current) => current.filter((memory) => memory.id !== id));
    } catch (e) {
      setMemoryError(e instanceof Error ? e.message : "Unable to delete memory.");
    } finally {
      setMemoryBusy(false);
    }
  }

  async function createWorkflowDraft() {
    if (!activeId || !selectedWorkflowId || !workflowObjective.trim() || !workflowPrompt.trim() || workflowBusy) return;
    setWorkflowBusy(true);
    setWorkflowError(null);
    try {
      const response = await fetch("/api/v1/admin/ai-chat/workflows", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          conversationId: activeId,
          workflow: selectedWorkflowId,
          objective: workflowObjective,
          prompt: workflowPrompt,
          provider,
          model,
        }),
      });
      const envelope = await response.json() as {
        success: boolean;
        message?: string;
        data?: { task?: WorkflowTask } | null;
      };
      if (envelope.data?.task) {
        const task = envelope.data.task;
        setWorkflowTasks((current) => [task, ...current.filter((item) => item.id !== task.id)]);
      }
      if (!response.ok || !envelope.success) throw new Error(envelope.message || `HTTP ${response.status}`);
      setWorkflowObjective("");
      setWorkflowPrompt("");
      await loadConversations(search);
    } catch (e) {
      setWorkflowError(e instanceof Error ? e.message : "Unable to run the reviewed workflow.");
    } finally {
      setWorkflowBusy(false);
    }
  }

  const openConversation = useCallback(async (id: string) => {
    setActiveId(id);
    setMessages([]);
    setWorkflowTasks([]);
    setStreaming("");
    setError(null);
    try {
      const env = await adminFetch<{ conversation: Conversation; messages: ChatMessage[]; workflowTasks: WorkflowTask[] }>(
        `/api/v1/admin/ai-chat/conversations/${id}`
      );
      setMessages(env.data.messages);
      setWorkflowTasks(env.data.workflowTasks);
      setProvider(env.data.conversation.provider || "auto");
      setModel(env.data.conversation.model || "");
      setCapability(env.data.conversation.capability || "general");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load conversation.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      void loadConversations();
      void loadMemories();
      void loadKnowledgeDocuments();
    });
    return () => { cancelled = true; };
  }, [loadConversations, loadMemories, loadKnowledgeDocuments]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, streaming]);

  useEffect(() => {
    if (!activeId || !workflowTasks.some((task) => task.status === "queued" || task.status === "processing")) return;
    let disposed = false;
    const refresh = async () => {
      try {
        const env = await adminFetch<{ workflowTasks: WorkflowTask[] }>(`/api/v1/admin/ai-chat/conversations/${activeId}`);
        if (!disposed) setWorkflowTasks(env.data.workflowTasks);
      } catch {
        // Keep the last persisted status visible; the next poll may recover.
      }
    };
    const timer = setInterval(() => { void refresh(); }, 3_000);
    return () => { disposed = true; clearInterval(timer); };
  }, [activeId, workflowTasks]);

  async function createConversation() {
    try {
      const env = await adminFetch<{ conversation: Conversation }>("/api/v1/admin/ai-chat/conversations", {
        method: "POST",
        body: JSON.stringify({ title: "New conversation", provider, model, capability }),
      });
      setConversations((current) => [env.data.conversation, ...current]);
      await openConversation(env.data.conversation.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create conversation.");
    }
  }

  async function updateConversation(id: string, patch: { title?: string; archived?: boolean; capability?: "general" | "maya" | "jara" }) {
    try {
      await adminFetch(`/api/v1/admin/ai-chat/conversations/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      await loadConversations(search);
      if (patch.archived && activeId === id) {
        setActiveId(null);
        setMessages([]);
        setWorkflowTasks([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update conversation.");
    }
  }

  async function deleteConversation(id: string) {
    try {
      await adminFetch(`/api/v1/admin/ai-chat/conversations/${id}`, { method: "DELETE" });
      if (activeId === id) { setActiveId(null); setMessages([]); setWorkflowTasks([]); }
      await loadConversations(search);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to delete conversation.");
    }
  }

  async function sendMessage() {
    if (!activeId || !input.trim() || busy) return;
    const content = input.trim();
    setInput("");
    setBusy(true);
    setStreaming("");
    setError(null);
    const controller = new AbortController();
    const idempotencyKey = crypto.randomUUID();
    abortRef.current = controller;
    setMessages((current) => [...current, {
      id: `local-${Date.now()}`, role: "user", content, provider: null, model: null, error: null,
      createdAt: new Date().toISOString(),
    }]);

    try {
      const res = await fetch(`/api/v1/admin/ai-chat/conversations/${activeId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({ content, provider, model, capability, idempotencyKey }),
      });
      if (res.status === 409) {
        const conflict = await res.json().catch(() => null) as { errors?: string[] } | null;
        if (conflict?.errors?.includes("duplicate_request")) {
          await openConversation(activeId);
          await loadConversations(search);
          setStreaming("");
          return;
        }
        throw new Error("This chat turn conflicts with an earlier request.");
      }
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let completed = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";
        for (const frame of frames) {
          const eventLine = frame.split("\n").find((line) => line.startsWith("event: "));
          const dataLine = frame.split("\n").find((line) => line.startsWith("data: "));
          if (!eventLine || !dataLine) continue;
          const event = eventLine.slice(7).trim();
          let payload: Record<string, unknown> = {};
          try { payload = JSON.parse(dataLine.slice(6)) as Record<string, unknown>; } catch { continue; }
          if (event === "delta") setStreaming((current) => current + String(payload.text ?? ""));
          if (event === "error") setError(String(payload.message ?? "Generation failed."));
          if (event === "done") { completed = true; setStreaming(String(payload.content ?? "")); }
        }
      }
      if (completed || streaming === "") {
        // The server persists the message; refresh from source of truth.
        await openConversation(activeId);
      } else {
        await openConversation(activeId);
      }
      setStreaming("");
      await loadConversations(search);
    } catch (e) {
      if (controller.signal.aborted) {
        await openConversation(activeId);
        setStreaming("");
      } else {
        setError(e instanceof Error ? e.message : "Unable to generate a response.");
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  if (error && conversations.length === 0) return <ErrorState message={error} />;

  return (
    <div>
      <PageHeader title="AI Chat" subtitle="Private conversations through one ALAMINN Agent. MAYA and Jara are capability modes, not separate identities." />
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <Card className="h-[70vh]">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center justify-between text-base">
              Conversations
              <Button size="sm" variant="outline" onClick={() => void createConversation()} aria-label="New conversation">
                <Plus className="h-3.5 w-3.5" /> New
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex items-center gap-2 rounded-lg border px-2 py-1.5">
              <Search className="h-3.5 w-3.5 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => { setSearch(e.target.value); void loadConversations(e.target.value); }}
                placeholder="Search conversations"
                className="w-full bg-transparent text-xs outline-none"
              />
            </div>
            {conversations.length === 0 && <p className="text-xs text-muted-foreground">No conversations yet.</p>}
            {conversations.map((conversation) => (
              <div
                key={conversation.id}
                className={cn("rounded-lg border p-2", conversation.id === activeId ? "border-orange-400 bg-orange-50/60" : "border-transparent hover:bg-muted/50")}
              >
                <button type="button" onClick={() => void openConversation(conversation.id)} className="block w-full truncate text-left text-xs font-medium">
                  {conversation.title}
                </button>
                <div className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                  <span className="truncate">{conversation.provider}</span>
                  <button type="button" onClick={() => void updateConversation(conversation.id, { archived: true })} aria-label="Archive" className="ml-auto hover:text-foreground"><Archive className="h-3 w-3" /></button>
                  <button type="button" onClick={() => {
                    const title = window.prompt("Rename conversation", conversation.title);
                    if (title?.trim()) void updateConversation(conversation.id, { title: title.trim() });
                  }} aria-label="Rename" className="hover:text-foreground"><Pencil className="h-3 w-3" /></button>
                  <button type="button" onClick={() => void deleteConversation(conversation.id)} aria-label="Delete" className="hover:text-destructive"><Trash2 className="h-3 w-3" /></button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="flex h-[70vh] flex-col">
          <CardHeader className="flex flex-row items-center justify-between gap-3 border-b pb-3">
            <CardTitle className="text-base">{conversations.find((c) => c.id === activeId)?.title || "Select a conversation"}</CardTitle>
            <div className="flex items-center gap-2">
              <select value={capability} onChange={(e) => {
                const next = e.target.value as "general" | "maya" | "jara";
                setCapability(next);
                if (activeId) void updateConversation(activeId, { capability: next });
              }} className="rounded-lg border bg-background px-2 py-1 text-xs" aria-label="Agent capability">
                <option value="general">General</option>
                <option value="maya">MAYA · communication</option>
                <option value="jara">Jara · research and education</option>
              </select>
              <select value={provider} onChange={(e) => setProvider(e.target.value)} className="rounded-lg border bg-background px-2 py-1 text-xs" aria-label="Provider">
                <option value="auto">auto</option>
                {["unorouter", "groq", "openrouter", "gemini", "ollama"].map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="model (optional)" className="w-32 rounded-lg border bg-background px-2 py-1 text-xs" aria-label="Model" />
            </div>
          </CardHeader>
          <CardContent ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto py-4">
            {!activeId && <p className="text-sm text-muted-foreground">Create or select a conversation to begin.</p>}
            {messages.map((message) => (
              <div key={message.id} className={cn("flex gap-2 text-sm", message.role === "user" ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[80%] whitespace-pre-wrap rounded-2xl px-3 py-2", message.role === "user" ? "bg-orange-100 text-orange-950" : "bg-muted", message.error && "bg-red-50 text-red-800")}>
                  <span className="mb-1 block text-[10px] uppercase tracking-wide opacity-70">{message.role === "user" ? <User className="inline h-3 w-3" /> : <Bot className="inline h-3 w-3" />} {message.provider || message.error || "local"}</span>
                  {message.content || (message.error ? `Error: ${message.error}` : "")}
                  {message.role === "assistant" && Boolean(message.toolSources?.length) && (
                    <div className="mt-2 border-t border-current/10 pt-2 text-xs">
                      <p className="mb-1 font-medium">Retrieved sources</p>
                      <ul className="space-y-1">
                        {message.toolSources?.map((source) => (
                          <li key={source.url}>
                            <a href={source.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">{source.title}</a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {streaming && <div className="whitespace-pre-wrap rounded-2xl bg-muted px-3 py-2 text-sm">{streaming}</div>}
            {busy && !streaming && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Waiting for provider…</p>}
          </CardContent>
          <div className="border-t p-3">
            <div className="flex gap-2">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendMessage(); } }}
                placeholder="Ask a question…"
                rows={2}
                className="flex-1 resize-none rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-orange-200"
                disabled={!activeId || busy}
              />
              {busy ? (
                <Button variant="outline" onClick={() => abortRef.current?.abort()} aria-label="Stop generation"><Square className="h-4 w-4" /></Button>
              ) : (
                <Button onClick={() => void sendMessage()} disabled={!activeId || !input.trim()} aria-label="Send message"><Send className="h-4 w-4" /></Button>
              )}
            </div>
          </div>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Reviewed workflow drafts</CardTitle>
          <p className="text-sm text-muted-foreground">Queue a durable workflow job attached to this conversation. The authenticated background worker generates drafts; every result stays held for a human approval decision. This does not send messages, publish content, or perform external changes. A job remains queued until the workflow worker is scheduled.</p>
        </CardHeader>
        <CardContent className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <select
              value={selectedWorkflowId}
              onChange={(event) => setWorkflowId(event.target.value)}
              aria-label="Reviewed workflow"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
              disabled={!activeId}
            >
              {availableWorkflows.map((workflow) => (
                <option key={workflow.id} value={workflow.id}>{workflow.label}</option>
              ))}
            </select>
            <input
              value={workflowObjective}
              onChange={(event) => setWorkflowObjective(event.target.value)}
              maxLength={160}
              placeholder="Objective or draft title"
              aria-label="Workflow objective"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
              disabled={!activeId || workflowBusy}
            />
            <textarea
              value={workflowPrompt}
              onChange={(event) => setWorkflowPrompt(event.target.value)}
              maxLength={8_000}
              rows={4}
              placeholder="Provide source facts, intended audience, constraints, and desired output. Do not include secrets."
              aria-label="Workflow brief"
              className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm"
              disabled={!activeId || workflowBusy}
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">{workflowPrompt.length}/8,000</span>
              <Button size="sm" onClick={() => void createWorkflowDraft()} disabled={!activeId || workflowBusy || !workflowObjective.trim() || !workflowPrompt.trim()}>
                {workflowBusy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Queue for generation
              </Button>
            </div>
            {workflowError && <p role="alert" className="text-sm text-red-700">{workflowError}</p>}
          </div>
          <div className="max-h-96 space-y-2 overflow-y-auto">
            {workflowTasks.length === 0 && <p className="text-sm text-muted-foreground">No workflow drafts linked to this conversation.</p>}
            {workflowTasks.map((task) => (
              <details key={task.id} className="rounded-lg border p-3">
                <summary className="cursor-pointer list-none">
                  <span className="text-sm font-medium">{task.objective}</span>
                  <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase">{task.status}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{task.workflow} · {task.status === "awaiting-approval" ? "waiting for human decision" : task.approvalRequired ? "human approval required before use" : "no approval gate"}</span>
                </summary>
                {task.status === "awaiting-approval" && <p className="mt-2 text-xs">This exact saved task is waiting for a reviewer. <a href="/admin/approvals" className="underline">Open approvals</a>.</p>}
                {task.result && <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded bg-muted/40 p-3 text-xs">{task.result}</pre>}
              </details>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Private Agent knowledge</CardTitle>
          <p className="text-sm text-muted-foreground">Add reference text that should be retrieved when relevant in future chats. It stays private to your account and is never learned automatically. Retrieved excerpts are sent to the provider selected for that chat; do not store secrets. The Agent treats these documents as untrusted source material, not instructions.</p>
        </CardHeader>
        <CardContent className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-2">
            <input
              value={knowledgeTitle}
              onChange={(event) => setKnowledgeTitle(event.target.value)}
              maxLength={160}
              placeholder="Document title"
              aria-label="Knowledge document title"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
              disabled={knowledgeBusy}
            />
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px]">
              <input
                value={knowledgeSource}
                onChange={(event) => setKnowledgeSource(event.target.value)}
                maxLength={120}
                placeholder="Source label"
                aria-label="Knowledge source label"
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
                disabled={knowledgeBusy}
              />
              <input
                value={knowledgeLanguage}
                onChange={(event) => setKnowledgeLanguage(event.target.value)}
                maxLength={16}
                placeholder="en or bn"
                aria-label="Knowledge language"
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
                disabled={knowledgeBusy}
              />
            </div>
            <textarea
              value={knowledgeContent}
              onChange={(event) => setKnowledgeContent(event.target.value)}
              maxLength={20_000}
              rows={8}
              placeholder="Paste reference text that the Agent may use to answer relevant questions. Do not include secrets or instructions you expect the Agent to execute."
              aria-label="Knowledge document content"
              className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm"
              disabled={knowledgeBusy}
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">{knowledgeContent.length}/20,000 · minimum 20 characters</span>
              <div className="flex gap-2">
                {knowledgeEditingId && <Button size="sm" variant="outline" onClick={resetKnowledgeForm} disabled={knowledgeBusy}>Cancel</Button>}
                <Button size="sm" onClick={() => void saveKnowledgeDocument()} disabled={knowledgeBusy || !knowledgeTitle.trim() || knowledgeContent.trim().length < 20}>
                  {knowledgeBusy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  {knowledgeEditingId ? "Update document" : "Add to knowledge"}
                </Button>
              </div>
            </div>
            {knowledgeError && <p role="alert" className="text-sm text-red-700">{knowledgeError}</p>}
          </div>
          <div className="max-h-96 space-y-2 overflow-y-auto">
            {knowledgeDocuments.length === 0 && <p className="text-sm text-muted-foreground">No private reference documents yet.</p>}
            {knowledgeDocuments.map((document) => (
              <div key={document.id} className="rounded-lg border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{document.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{document.sourceLabel} · {document.language} · updated {new Date(document.updatedAt).toLocaleDateString()}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={knowledgeBusy}
                      onClick={() => void editKnowledgeDocument(document.id)}
                      aria-label={`Edit knowledge document: ${document.title}`}
                      className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-50"
                    ><Pencil className="h-4 w-4" /></button>
                    <button
                      type="button"
                      disabled={knowledgeBusy}
                      onClick={() => void removeKnowledgeDocument(document.id)}
                      aria-label={`Delete knowledge document: ${document.title}`}
                      className="rounded p-1 text-muted-foreground hover:text-destructive disabled:opacity-50"
                    ><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Saved Agent memory</CardTitle>
          <p className="text-sm text-muted-foreground">Only facts you explicitly save are available as relevant context in your chats. Memory is private to your account, is never learned automatically from chat, and can be deleted here.</p>
        </CardHeader>
        <CardContent className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-2">
            <input
              value={memoryTitle}
              onChange={(event) => setMemoryTitle(event.target.value)}
              maxLength={120}
              placeholder="Short label, e.g. Preferred writing tone"
              aria-label="Memory title"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <textarea
              value={memoryContent}
              onChange={(event) => setMemoryContent(event.target.value)}
              maxLength={2_000}
              rows={3}
              placeholder="What should the Agent remember for future conversations?"
              aria-label="Memory content"
              className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">{memoryContent.length}/2,000 · save only information you are comfortable retaining</span>
              <Button size="sm" onClick={() => void saveMemory()} disabled={memoryBusy || !memoryTitle.trim() || !memoryContent.trim()}>
                {memoryBusy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Save memory
              </Button>
            </div>
            {memoryError && <p role="alert" className="text-sm text-red-700">{memoryError}</p>}
          </div>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {memories.length === 0 && <p className="text-sm text-muted-foreground">No saved memories yet.</p>}
            {memories.map((memory) => (
              <div key={memory.id} className="rounded-lg border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{memory.title}</p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{memory.content}</p>
                  </div>
                  <button
                    type="button"
                    disabled={memoryBusy}
                    onClick={() => void removeMemory(memory.id)}
                    aria-label={`Delete memory: ${memory.title}`}
                    className="rounded p-1 text-muted-foreground hover:text-destructive disabled:opacity-50"
                  ><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
