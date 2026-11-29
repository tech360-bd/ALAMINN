// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicScheduleMeetingHost } from "@/components/site/public-schedule-meeting-host";

vi.mock("@/components/site/schedule-meeting-modal", () => ({
  ScheduleMeetingModal: ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) =>
    open ? (
      <div role="dialog" aria-label="Schedule a meeting">
        <button onClick={() => onOpenChange(false)}>Close schedule</button>
      </div>
    ) : null,
}));

afterEach(() => cleanup());

describe("multi-page public schedule host", () => {
  it("opens the schedule modal when the public navigation event is dispatched", async () => {
    render(<PublicScheduleMeetingHost />);
    window.dispatchEvent(new CustomEvent("alaminn:open-schedule-meeting"));
    expect(await screen.findByRole("dialog", { name: "Schedule a meeting" })).toBeInTheDocument();
  });

  it("closes the modal and does not take over Cmd/Ctrl+J", async () => {
    render(<PublicScheduleMeetingHost />);
    window.dispatchEvent(new CustomEvent("alaminn:open-schedule-meeting"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close schedule" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "j", ctrlKey: true }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("removes its schedule listener when the public page unmounts", () => {
    const { unmount } = render(<PublicScheduleMeetingHost />);
    unmount();
    window.dispatchEvent(new CustomEvent("alaminn:open-schedule-meeting"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
