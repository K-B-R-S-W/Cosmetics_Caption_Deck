// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AlignmentStatus } from "./AlignmentStatus";

describe("AlignmentStatus", () => {
  it("announces queued and aligning states", () => {
    const { rerender } = render(<AlignmentStatus state="queued" />);
    expect(screen.getByRole("status").textContent).toContain("Aligning word timings");
    rerender(<AlignmentStatus state="aligning" />);
    expect(screen.getByRole("status").textContent).toContain("Aligning word timings");
  });

  it("shows a dismissible failure note", () => {
    const onDismiss = vi.fn();
    render(<AlignmentStatus state="failed" onDismiss={onDismiss} />);
    expect(screen.getByRole("status").textContent).toContain("Using the original timing");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("renders nothing for none, completed or cancelled", () => {
    for (const state of ["none", "completed", "cancelled"] as const) {
      const { container, unmount } = render(<AlignmentStatus state={state} />);
      expect(container.textContent).toBe("");
      unmount();
    }
  });

  it("renders nothing when disabled", () => {
    const { container } = render(<AlignmentStatus state={null} />);
    expect(container.textContent).toBe("");
  });
});
