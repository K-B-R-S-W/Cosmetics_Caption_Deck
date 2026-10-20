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
    onMoveCue: vi.fn(),
    onResizeCue: vi.fn(),
    onNudgeCue: vi.fn(),
    onSplitCue: vi.fn(),
    onMergeCue: vi.fn(),
    onDuplicateCue: vi.fn(),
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

  it("uses roving tabindex and Alt+Arrow navigation", () => {
    const { props } = renderTimeline({ selectedCueId: "a" });
    const first = screen.getByRole("button", { name: "Caption 1: Alpha full text" });
    const second = screen.getByRole("button", { name: /Caption 2:/ });
    expect(first).toHaveAttribute("tabindex", "0");
    expect(second).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(first, { key: "ArrowRight", altKey: true });
    expect(props.onSelectCue).toHaveBeenCalledWith("b");
    expect(props.onSeek).toHaveBeenCalledWith(1_200);
  });

  it("nudges by 30 ms, or 300 ms with Shift", () => {
    const { props } = renderTimeline({ selectedCueId: "a" });
    const first = screen.getByRole("button", { name: "Caption 1: Alpha full text" });

    fireEvent.keyDown(first, { key: "ArrowRight" });
    fireEvent.keyDown(first, { key: "ArrowLeft", shiftKey: true });

    expect(props.onNudgeCue).toHaveBeenNthCalledWith(1, "a", 30);
    expect(props.onNudgeCue).toHaveBeenNthCalledWith(2, "a", -300);
  });

  it("activates the focused block with Enter or Space", () => {
    const { props } = renderTimeline();
    const first = screen.getByRole("button", { name: "Caption 1: Alpha full text" });
    fireEvent.keyDown(first, { key: "Enter" });
    fireEvent.keyDown(first, { key: " " });

    expect(props.onSelectCue).toHaveBeenCalledTimes(2);
  });

  it("renders the working Step 12 toolbar actions", () => {
    renderTimeline({ selectedCueId: "a", canUndo: true });
    for (const name of [
      "Undo",
      "Redo",
      "Zoom out timeline",
      "Zoom in timeline",
      "Add",
      "−30 ms",
      "+30 ms",
      "Split",
      "Merge next",
      "Duplicate",
      "Delete",
      "Shortcuts",
    ]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("shows a live drag preview and commits one move on pointer-up", () => {
    const { props } = renderTimeline({ selectedCueId: "b" });
    const block = screen.getByRole("button", { name: /Caption 2:/ });

    fireEvent.pointerDown(block, { clientX: 100 });
    fireEvent.pointerMove(window, { clientX: 124 });
    expect(block).toHaveAttribute("data-start-ms", "1700");
    expect(props.onMoveCue).not.toHaveBeenCalled();

    fireEvent.pointerUp(window);
    expect(props.onMoveCue).toHaveBeenCalledTimes(1);
    expect(props.onMoveCue).toHaveBeenCalledWith("b", 500);
  });

  it("cancels a drag with Escape without committing", () => {
    const { props } = renderTimeline({ selectedCueId: "b" });
    const block = screen.getByRole("button", { name: /Caption 2:/ });

    fireEvent.pointerDown(block, { clientX: 100 });
    fireEvent.pointerMove(window, { clientX: 124 });
    fireEvent.keyDown(window, { key: "Escape" });

    expect(block).toHaveAttribute("data-start-ms", "1200");
    expect(props.onMoveCue).not.toHaveBeenCalled();
  });

  it("routes the editing keyboard shortcuts to commands", () => {
    const { props } = renderTimeline({ selectedCueId: "a" });
    const first = screen.getByRole("button", { name: "Caption 1: Alpha full text" });

    for (const key of ["s", "m", "d", "Delete"]) {
      fireEvent.keyDown(first, { key });
    }

    expect(props.onSplitCue).toHaveBeenCalledWith("a");
    expect(props.onMergeCue).toHaveBeenCalledWith("a");
    expect(props.onDuplicateCue).toHaveBeenCalledWith("a");
    expect(props.onDelete).toHaveBeenCalledOnce();
  });

  it("shows loading and non-fatal waveform failure states", () => {
    const { rerender, props } = renderTimeline({
      waveformStatus: "loading",
      waveformProgress: 0.5,
    });
    expect(screen.getByText("Loading waveform… 50%")).toBeInTheDocument();

    rerender(<Timeline {...props} waveformStatus="error" />);
    expect(screen.getByText(
      "Waveform unavailable. Caption editing still works.",
    )).toBeInTheDocument();
  });
});
