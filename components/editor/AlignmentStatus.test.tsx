// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AlignmentStatus } from "./AlignmentStatus";

describe("AlignmentStatus", () => {
  it("renders nothing while queued or aligning because the banner owns progress", () => {
    for (const state of ["queued", "aligning"] as const) {
      const { container, unmount } = render(<AlignmentStatus state={state} />);
      expect(container.textContent).toBe("");
      unmount();
    }
  });

  it.each(["failed", "expired", "cancelled"] as const)(
    "shows a dismissible fallback note for %s",
    (state) => {
      const onDismiss = vi.fn();
      render(<AlignmentStatus state={state} onDismiss={onDismiss} />);
      expect(screen.getByRole("status").textContent).toContain(
        "Using the original timing",
      );
      fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
      expect(onDismiss).toHaveBeenCalledOnce();
    },
  );

  it("renders nothing for none or completed", () => {
    for (const state of ["none", "completed"] as const) {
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
