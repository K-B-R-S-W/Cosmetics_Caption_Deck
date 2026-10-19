// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CaptionCue } from "@/lib/captions";
import { Timeline } from "./Timeline";

afterEach(cleanup);

const cues: CaptionCue[] = [
  { id: "a", startMs: 500, endMs: 1_000, text: "Alpha full text", words: [] },
  {
    id: "b",
    startMs: 1_200,
    endMs: 1_500,
    text: "Beta full text",
    words: [{
      id: "b-word",
      text: "Beta",
      startMs: 1_200,
      endMs: 1_500,
      timingSource: "approximate",
    }],
  },
];

function renderTimeline(overrides: Partial<React.ComponentProps<typeof Timeline>> = {}) {
  const props: React.ComponentProps<typeof Timeline> = {
    cues,
    durationMs: 2_000,
    currentTimeMs: 0,
    zoom: 1,
    selectedCueId: null,
    canUndo: false,
    canRedo: false,
    onSeek: vi.fn(),
    onSelectCue: vi.fn(),
    onZoomChange: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onAdd: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<Timeline {...props} />) };
}

describe("Timeline interactions", () => {
  it("selects a block and moves the playhead to its start", () => {
    const { props } = renderTimeline();
    fireEvent.click(screen.getByRole("button", { name: "Caption 2: Beta full text, approximate timing" }));

    expect(props.onSelectCue).toHaveBeenCalledWith("b");
    expect(props.onSeek).toHaveBeenCalledWith(1_200);
  });

  it("uses roving tabindex and arrow-key navigation", () => {
    const { props } = renderTimeline({ selectedCueId: "a" });
    const first = screen.getByRole("button", { name: "Caption 1: Alpha full text" });
    const second = screen.getByRole("button", { name: /Caption 2:/ });
    expect(first).toHaveAttribute("tabindex", "0");
    expect(second).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(props.onSelectCue).toHaveBeenCalledWith("b");
    expect(props.onSeek).toHaveBeenCalledWith(1_200);
  });

  it("activates the focused block with Enter or Space", () => {
    const { props } = renderTimeline();
    const first = screen.getByRole("button", { name: "Caption 1: Alpha full text" });
    fireEvent.keyDown(first, { key: "Enter" });
    fireEvent.keyDown(first, { key: " " });

    expect(props.onSelectCue).toHaveBeenCalledTimes(2);
  });

  it("only renders working Step 11 toolbar actions", () => {
    renderTimeline({ selectedCueId: "a", canUndo: true });
    for (const name of ["Undo", "Redo", "Zoom out timeline", "Zoom in timeline", "Add", "Delete"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: /split|merge|duplicate|nudge/i }))
      .not.toBeInTheDocument();
  });
});
