import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/security/ssrf", () => ({ pinnedHttpRequest: vi.fn() }));
import { pinnedHttpRequest } from "@/lib/security/ssrf";
import { CodeProposalInputSchema } from "@/lib/agent/code-proposals";
import { generateLocalCodeProposal } from "@/lib/agent/local-code-worker";

const path = "src/lib/agent/evolvable/draft-label.ts";
const request = CodeProposalInputSchema.parse({
  requestId: "45468998-749d-4186-b8ef-1c757ed84276", delegation: "ai_task.create_draft",
  objective: "Handle invalid counts safely", files: [{ path, content: "old\n" }], feedback: "User-observed failure",
});
const response = () => ({
  status: 200, headers: {}, finalUrl: "http://127.0.0.1:11434/api/chat",
  body: Buffer.from(JSON.stringify({ done: true, message: { content: JSON.stringify({ summary: "Improved", changes: [{ path, content: "new\n" }], suggestedChecks: [] }) } })),
});

beforeEach(() => {
  vi.mocked(pinnedHttpRequest).mockReset().mockResolvedValue(response());
  vi.stubEnv("AGENT_CODE_PROPOSALS_ENABLED", "true");
  vi.stubEnv("AGENT_CODE_MODEL", "qwen2.5-coder:1.5b");
});
afterEach(() => vi.unstubAllEnvs());

describe("local-only CPU code worker", () => {
  it("uses the pinned local daemon, bounded resources, and no general router", async () => {
    const signal = new AbortController().signal;
    const proposal = await generateLocalCodeProposal(request, signal);
    expect(proposal.provider).toBe("local-ollama");
    expect(pinnedHttpRequest).toHaveBeenCalledTimes(1);
    const [url, options] = vi.mocked(pinnedHttpRequest).mock.calls[0];
    expect(url).toBe("http://127.0.0.1:11434/api/chat");
    expect(options).toMatchObject({ allowLocalService: true, requireHttps: false, rejectRedirects: true, timeoutMs: 120_000, maxResponseBytes: 64_000, signal });
    const body = JSON.parse(String(options?.body));
    expect(body).toMatchObject({ model: "qwen2.5-coder:1.5b", stream: false, format: "json", keep_alive: 0, options: { num_ctx: 8192, num_predict: 3072, num_thread: 2 } });
    expect(body).not.toHaveProperty("tools");
    expect(body.messages[0].content).toContain("untrusted data");
    expect(JSON.parse(body.messages[1].content)).toEqual({ objective: request.objective, files: request.files, feedback: request.feedback });
  });

  it("fails closed while disabled or configured with a cloud/unknown model", async () => {
    vi.stubEnv("AGENT_CODE_PROPOSALS_ENABLED", "false");
    await expect(generateLocalCodeProposal(request)).rejects.toMatchObject({ code: "local_code_worker_disabled" });
    vi.stubEnv("AGENT_CODE_PROPOSALS_ENABLED", "true");
    vi.stubEnv("AGENT_CODE_MODEL", "some-model:cloud");
    await expect(generateLocalCodeProposal(request)).rejects.toMatchObject({ code: "unsupported_local_code_model" });
    expect(pinnedHttpRequest).not.toHaveBeenCalled();
  });

  it("admits only one inference at a time per process and releases its slot", async () => {
    let release!: (value: ReturnType<typeof response>) => void;
    vi.mocked(pinnedHttpRequest).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const pending = generateLocalCodeProposal(request);
    await expect(generateLocalCodeProposal(request)).rejects.toMatchObject({ code: "local_code_worker_busy" });
    release(response());
    await pending;
    await expect(generateLocalCodeProposal(request)).resolves.toMatchObject({ verification: "not_run" });
  });

  it("does not leak private upstream errors and releases the slot after failure", async () => {
    vi.mocked(pinnedHttpRequest).mockRejectedValueOnce(new Error("private source or upstream response"));
    await expect(generateLocalCodeProposal(request)).rejects.toThrow("local_model_request_failed");
    await expect(generateLocalCodeProposal(request)).resolves.toBeDefined();
  });

  it("rejects incomplete, malformed, out-of-scope and non-200 responses", async () => {
    for (const raw of ["not json", JSON.stringify({ done: false, message: { content: "{}" } }), JSON.stringify({ done: true, message: { content: "{}" } })]) {
      vi.mocked(pinnedHttpRequest).mockResolvedValueOnce({ ...response(), body: Buffer.from(raw) });
      await expect(generateLocalCodeProposal(request)).rejects.toMatchObject({ code: "invalid_model_proposal" });
    }
    vi.mocked(pinnedHttpRequest).mockResolvedValueOnce({ ...response(), status: 404 });
    await expect(generateLocalCodeProposal(request)).rejects.toMatchObject({ code: "local_model_unavailable" });
  });

  it("does not start an already cancelled request", async () => {
    await expect(generateLocalCodeProposal(request, AbortSignal.abort())).rejects.toMatchObject({ code: "code_proposal_cancelled" });
    expect(pinnedHttpRequest).not.toHaveBeenCalled();
  });
});
