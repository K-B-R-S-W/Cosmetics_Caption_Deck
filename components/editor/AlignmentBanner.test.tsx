// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AlignmentBanner,
  formatAlignmentElapsed,
} from "./AlignmentBanner";

describe("AlignmentBanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-18T07:41:05Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["queued", "aligning"] as const)(
    "shows the three steps, help line and timer for %s",
    (state) => {
      render(<AlignmentBanner state={state} />);
      const banner = screen.getByTestId("alignment-banner");
      expect(banner).toHaveTextContent("Transcribed ✓");
      expect(banner).toHaveTextContent("Aligning word timing…");
      expect(banner).toHaveTextContent("Ready");
      expect(banner).toHaveTextContent(
        "You can keep editing text and style. Export unlocks when timing is ready.",
      );
      expect(screen.getByRole("status")).toHaveTextContent(
        /Transcribed ✓\s*→\s*Aligning word timing…\s*→\s*Ready/,
      );
    },
  );

  it("keeps the ticking timer out of the live region and advances it", () => {
    render(<AlignmentBanner state="aligning" />);
    const timer = screen.getByText("0:00");
    expect(timer).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("status")).not.toContainElement(timer);

    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    expect(screen.getByText("1:05")).toHaveAttribute("aria-hidden", "true");
  });

  it("keeps one elapsed clock when queued becomes aligning", () => {
    const { rerender } = render(<AlignmentBanner state="queued" />);
    act(() => {
      vi.advanceTimersByTime(12_000);
    });
    rerender(<AlignmentBanner state="aligning" />);
    expect(screen.getByText("0:12")).toBeVisible();
    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(screen.getByText("0:15")).toBeVisible();
  });

  it.each([
    "completed",
    "failed",
    "expired",
    "cancelled",
    "none",
    null,
  ] as const)("renders nothing for %s", (state) => {
    const { container } = render(<AlignmentBanner state={state} />);
    expect(container.textContent).toBe("");
  });

  it("formats elapsed time as m:ss", () => {
    expect(formatAlignmentElapsed(0)).toBe("0:00");
    expect(formatAlignmentElapsed(9_999)).toBe("0:09");
    expect(formatAlignmentElapsed(60_000)).toBe("1:00");
    expect(formatAlignmentElapsed(3_599_000)).toBe("59:59");
  });
});
