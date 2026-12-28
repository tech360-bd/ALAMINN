// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodeEvolutionWorkspace } from "@/components/admin/code-evolution-workspace";

const path = "src/lib/agent/evolvable/draft-label.ts";
const envelope = (data: unknown, status = 200) => new Response(JSON.stringify({ success: status < 400, data, message: status < 400 ? "OK" : "Temporary failure" }), { status });
const saved = {
  taskId: "code-test-task", replayed: false,
  proposal: { changes: [{ path, content: "revised source" }], patch: "review diff", summary: "A code proposal", suggestedChecks: ["Inspect invalid counts."] },
};

beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(envelope({ enabled: true, model: "qwen2.5-coder:1.5b", connected: "not_checked" }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function ready() {
  render(<CodeEvolutionWorkspace />);
  await screen.findByText(/Enabled · qwen2.5-coder:1.5b/);
}
function delegate() {
  fireEvent.change(screen.getByLabelText("Improvement objective"), { target: { value: "Handle invalid counts safely" } });
  fireEvent.click(screen.getByRole("checkbox"));
}

describe("local code improvement workspace", () => {
  it("states its limits and requires explicit draft delegation", async () => {
    await ready();
    expect(screen.getByText("Review-only worker, not autonomous super admin")).toBeInTheDocument();
    expect(screen.getByText(/connectivity not checked/)).toBeInTheDocument();
    expect(screen.getByText(/staff who have AI-task viewing permissions/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate and save review draft" })).toBeDisabled();
    delegate();
    expect(screen.getByRole("button", { name: "Generate and save review draft" })).toBeEnabled();
  });

  it("never enables generation while the operator feature flag is off", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(envelope({ enabled: false, model: "qwen2.5-coder:1.5b" }));
    render(<CodeEvolutionWorkspace />);
    await screen.findByText(/Disabled · qwen2.5-coder:1.5b/);
    delegate();
    expect(screen.getByRole("button", { name: "Generate and save review draft" })).toBeDisabled();
    expect(screen.getByText(/Operator setup required/)).toBeInTheDocument();
  });

  it("submits only explicit source/delegation and treats iteration as form editing, not execution", async () => {
    await ready();
    vi.mocked(fetch).mockResolvedValueOnce(envelope(saved, 201));
    delegate();
    fireEvent.click(screen.getByRole("button", { name: "Generate and save review draft" }));
    await screen.findByText(/tests NOT RUN · code NOT APPLIED/);
    const [url, options] = vi.mocked(fetch).mock.calls[1];
    expect(url).toBe("/api/v1/admin/ai-agent/code-proposals");
    const body = JSON.parse(String(options?.body));
    expect(body).toMatchObject({ delegation: "ai_task.create_draft", objective: "Handle invalid counts safely", files: [{ path, content: expect.any(String) }] });
    expect(body).not.toHaveProperty("role");
    expect(body).not.toHaveProperty("provider");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    // Editing invalid JSON after a response must not break the iteration action.
    fireEvent.change(screen.getByLabelText("Explicit source files (JSON)"), { target: { value: "invalid JSON" } });
    fireEvent.click(screen.getByRole("button", { name: "Use proposal for next iteration" }));
    expect(JSON.parse((screen.getByLabelText("Explicit source files (JSON)") as HTMLTextAreaElement).value)).toEqual([{ path, content: "revised source" }]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Generate and save review draft" })).toBeDisabled();
  });

  it("keeps the request ID on retry, but changes it for a revision", async () => {
    await ready();
    vi.mocked(fetch).mockImplementation(async () => envelope(null, 503));
    delegate();
    const generate = screen.getByRole("button", { name: "Generate and save review draft" });
    fireEvent.click(generate);
    await screen.findByRole("alert");
    await waitFor(() => expect(generate).toBeEnabled());
    fireEvent.click(generate);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(generate).toBeEnabled());
    const first = JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body));
    const second = JSON.parse(String(vi.mocked(fetch).mock.calls[2][1]?.body));
    expect(second.requestId).toBe(first.requestId);
    fireEvent.change(screen.getByLabelText("Test feedback (optional, user-supplied and unverified)"), { target: { value: "Different feedback" } });
    fireEvent.click(generate);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
    const revised = JSON.parse(String(vi.mocked(fetch).mock.calls[3][1]?.body));
    expect(revised.requestId).not.toBe(first.requestId);
  });
});
