// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CaptionCue } from "@/lib/captions";
import { WordStrip, layoutWordChips, wordStripNeedsMoreZoom } from "./WordStrip";

const cue: CaptionCue = {
  id: "cue-1",
  startMs: 0,
  endMs: 1_500,
  text: "ක්‍රියාත්මක Parliament පාර්ලිමේන්තුව",
  words: [
    { id: "w1", text: "ක්‍රියාත්මක", startMs: 0, endMs: 500, timingSource: "approximate" },
    { id: "w2", text: "Parliament", startMs: 500, endMs: 1_000, timingSource: "approximate" },
    { id: "w3", text: "පාර්ලිමේන්තුව", startMs: 1_000, endMs: 1_500, timingSource: "approximate" },
  ],
};

const gappedCue: CaptionCue = {
  ...cue,
  words: [
    { ...cue.words[0], endMs: 450 },
    { ...cue.words[1], startMs: 500, endMs: 950 },
    { ...cue.words[2], startMs: 1_000, endMs: 1_450 },
  ],
};

function renderStrip(overrides: Partial<React.ComponentProps<typeof WordStrip>> = {}) {
  const props: React.ComponentProps<typeof WordStrip> = {
    cue,
    pixelsPerMs: 0.1,
    durationMs: 2_000,
    playheadMs: 750,
    onSeek: vi.fn(),
    onPreview: vi.fn(),
    onCommit: vi.fn(() => null),
    onReset: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<WordStrip {...props} />) };
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("WordStrip", () => {
  it("lays out stored intervals and detects unusably narrow chips", () => {
    expect(layoutWordChips(cue.words, 0.1)).toEqual([
      { id: "w1", leftPx: 0, widthPx: 50 },
      { id: "w2", leftPx: 50, widthPx: 50 },
      { id: "w3", leftPx: 100, widthPx: 50 },
    ]);
    expect(wordStripNeedsMoreZoom(cue.words, 0.1)).toBe(false);
    expect(wordStripNeedsMoreZoom(cue.words, 0.05)).toBe(true);
  });

  it("shows a stable empty state and the minimum-width zoom message", () => {
    const { rerender, props } = renderStrip({ cue: null });
    expect(screen.getByText("Select a caption to edit its word timing.")).toBeVisible();
    rerender(<WordStrip {...props} cue={cue} pixelsPerMs={0.05} />);
    expect(screen.getByText("Zoom in to edit word timing.")).toBeVisible();
  });

  it("renders Unicode chips with complete accessible timing names", () => {
    renderStrip();
    expect(screen.getByRole("button", { name: /ක්‍රියාත්මක, start 0\.000 seconds/ }))
      .toHaveAttribute("title", "ක්‍රියාත්මක");
    expect(screen.getByRole("button", { name: /පාර්ලිමේන්තුව/ })).toBeVisible();
    expect(screen.getByText("Automatic · 3 words")).toBeVisible();
  });

  it("disables reset for automatic timing and enables it for manual timing", () => {
    const { rerender, props } = renderStrip();
    expect(screen.getByRole("button", { name: "Reset word timing" }))
      .toBeDisabled();
    const manual = {
      ...cue,
      words: cue.words.map((word) => ({ ...word, timingSource: "manual" as const })),
    };
    rerender(<WordStrip {...props} cue={manual} />);
    fireEvent.click(screen.getByRole("button", { name: "Reset word timing" }));
    expect(props.onReset).toHaveBeenCalledWith(cue.id);
    expect(screen.getByText("Hand-edited · 3 words")).toBeVisible();
  });

  it("uses planner-backed keyboard move, boundary, and blocking messages", () => {
    const { props, rerender } = renderStrip({ cue: gappedCue });
    const first = screen.getByRole("button", { name: /ක්‍රියාත්මක, start/ });
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(props.onCommit).toHaveBeenCalledWith(
      cue.id,
      "w1",
      { type: "move", deltaMs: 10 },
      expect.stringContaining("word-strip:"),
    );
    expect(screen.getByText(/start 0\.010 seconds \(10 ms\)/)).toBeVisible();

    fireEvent.blur(first);
    rerender(<WordStrip {...props} cue={cue} />);
    const end = screen.getByRole("slider", { name: "End boundary for ක්‍රියාත්මක" });
    fireEvent.focus(end);
    fireEvent.keyDown(end, { key: "ArrowLeft", shiftKey: true });
    expect(props.onCommit).toHaveBeenLastCalledWith(
      cue.id,
      "w1",
      { type: "boundary", timeMs: 400, single: true, side: "previous" },
      expect.stringContaining("word-strip:"),
    );

    const start = screen.getByRole("slider", { name: "Start boundary for ක්‍රියාත්මක" });
    fireEvent.keyDown(start, { key: "ArrowLeft" });
    expect(screen.getByText(/inside the caption/)).toBeVisible();
  });

  it("seeks with Enter and exposes roving chip tab order plus slider values", () => {
    const { props } = renderStrip();
    const buttons = screen.getAllByRole("button").filter((item) =>
      item.classList.contains("cd-word-chip-body"));
    expect(buttons.map((item) => item.tabIndex)).toEqual([0, -1, -1]);
    fireEvent.focus(buttons[1]);
    expect(buttons.map((item) => item.tabIndex)).toEqual([-1, 0, -1]);
    fireEvent.keyDown(buttons[1], { key: "Enter" });
    expect(props.onSeek).toHaveBeenCalledWith(500);
    expect(screen.getByRole("slider", { name: "End boundary for Parliament" }))
      .toHaveAttribute("aria-valuetext", "1.000 seconds (1000 ms)");
  });

  it("shows offset/speed guidance and effective-position ghosts", () => {
    const { container } = renderStrip({ wordTiming: { offsetMs: 100, speed: 0.8 } });
    expect(screen.getByText(
      "Offset +100 ms, speed 0.80× is applied after these edits.",
    )).toBeVisible();
    expect(container.querySelectorAll(".cd-word-chip-ghost")).toHaveLength(3);
  });

  it("previews and commits one pointer move, while Escape cancels", () => {
    const { props } = renderStrip({ cue: gappedCue });
    const chip = screen.getByRole("button", { name: /ක්‍රියාත්මක, start/ });
    fireEvent.pointerDown(chip, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 105, pointerId: 1, altKey: true });
    expect(props.onPreview).toHaveBeenCalledWith(cue.id, expect.any(Array));
    fireEvent.pointerUp(window, { clientX: 105, pointerId: 1, altKey: true });
    expect(props.onCommit).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(chip, { clientX: 100, pointerId: 2 });
    fireEvent.pointerMove(window, { clientX: 110, pointerId: 2 });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onCommit).toHaveBeenCalledTimes(1);
    expect(props.onPreview).toHaveBeenLastCalledWith(cue.id, null);
  });

  it("clears a valid transient preview when a later pointer proposal is blocked", () => {
    const { props } = renderStrip({ cue: gappedCue });
    const chip = screen.getByRole("button", { name: /ක්‍රියාත්මක, start/ });
    fireEvent.pointerDown(chip, { clientX: 100, pointerId: 30 });
    fireEvent.pointerMove(window, { clientX: 105, pointerId: 30, altKey: true });
    expect(props.onPreview).toHaveBeenLastCalledWith(cue.id, expect.any(Array));
    fireEvent.pointerMove(window, { clientX: 500, pointerId: 30, altKey: true });
    expect(props.onPreview).toHaveBeenLastCalledWith(cue.id, null);
    expect(screen.getByText(/inside the caption|overlap/u)).toBeVisible();
    fireEvent.pointerUp(window, { clientX: 500, pointerId: 30, altKey: true });
    expect(props.onCommit).not.toHaveBeenCalled();
  });

  it.each([
    ["start", "Start boundary for ක්‍රියාත්මක", 100, 105, {
      type: "resize-start", timeMs: 50,
    }],
    ["end", "End boundary for පාර්ලිමේන්තුව", 100, 95, {
      type: "resize-end", timeMs: 1_400,
    }],
  ] as const)("commits one pointer resize at the %s edge", (_label, accessibleName, from, to, edit) => {
    const { props } = renderStrip({ cue: gappedCue });
    const handle = screen.getByRole("slider", { name: accessibleName });
    fireEvent.pointerDown(handle, { clientX: from, pointerId: 4 });
    fireEvent.pointerMove(window, { clientX: to, pointerId: 4, altKey: true });
    fireEvent.pointerUp(window, { clientX: to, pointerId: 4, altKey: true });
    expect(props.onCommit).toHaveBeenCalledWith(
      cue.id,
      expect.any(String),
      edit,
      expect.stringContaining("word-strip:"),
    );
  });

  it("moves a shared boundary together, or only one side with Shift", () => {
    const { props } = renderStrip();
    const handle = screen.getByRole("slider", { name: "End boundary for ක්‍රියාත්මක" });
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 5 });
    fireEvent.pointerMove(window, { clientX: 95, pointerId: 5, altKey: true });
    fireEvent.pointerUp(window, { clientX: 95, pointerId: 5, altKey: true });
    expect(props.onCommit).toHaveBeenLastCalledWith(
      cue.id,
      "w1",
      { type: "boundary", timeMs: 450, single: false, side: "previous" },
      expect.any(String),
    );

    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 6 });
    fireEvent.pointerMove(window, { clientX: 95, pointerId: 6, altKey: true, shiftKey: true });
    fireEvent.pointerUp(window, { clientX: 95, pointerId: 6, altKey: true, shiftKey: true });
    expect(props.onCommit).toHaveBeenLastCalledWith(
      cue.id,
      "w1",
      { type: "boundary", timeMs: 450, single: true, side: "previous" },
      expect.any(String),
    );
  });

  it("keeps handles beside a real gap independent instead of moving a shared boundary", () => {
    const { props } = renderStrip({ cue: gappedCue });
    const firstEnd = screen.getAllByRole("slider", { name: /End boundary for/u })[0];
    fireEvent.pointerDown(firstEnd, { clientX: 100, pointerId: 20 });
    fireEvent.pointerMove(window, { clientX: 95, pointerId: 20, altKey: true });
    fireEvent.pointerUp(window, { clientX: 95, pointerId: 20, altKey: true });
    expect(props.onCommit).toHaveBeenLastCalledWith(
      cue.id,
      "w1",
      { type: "resize-end", timeMs: 400 },
      expect.any(String),
    );
  });

  it("supports a one-word caption without exposing a shared boundary", () => {
    const oneWordCue = { ...cue, text: "Only", words: [{ ...cue.words[0], text: "Only", endMs: 1_500 }] };
    const { props } = renderStrip({ cue: oneWordCue });
    const end = screen.getByRole("slider", { name: "End boundary for Only" });
    fireEvent.keyDown(end, { key: "ArrowLeft" });
    expect(props.onCommit).toHaveBeenCalledWith(
      cue.id,
      "w1",
      { type: "resize-end", timeMs: 1_490 },
      expect.any(String),
    );
  });

  it("snaps to the playhead, neighboring edges and derived speech edges unless Alt is held", () => {
    const waveformPeaks = {
      formatVersion: 1 as const,
      durationMs: 1_500,
      bucketCount: 15,
      values: Float32Array.from([
        0, 0, 0, 0, -.1, .1, -.1, .1, -.1, .1, -.1, .1,
        0, 0, 0, 0, 0, 0, -.1, .1, -.1, .1, -.1, .1, -.1, .1, -.1, .1, 0, 0,
      ]),
      sampleRate: 100,
    };
    const { props } = renderStrip({ cue: gappedCue, playheadMs: 250, waveformPeaks });
    const handle = screen.getByRole("slider", { name: "End boundary for ක්‍රියාත්මක" });

    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 7 });
    fireEvent.pointerMove(window, { clientX: 80.5, pointerId: 7 });
    expect(screen.getByText("Snapped to playhead.")).toBeVisible();
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 8 });
    fireEvent.pointerMove(window, { clientX: 104.5, pointerId: 8 });
    expect(screen.getByText("Snapped to neighbor.")).toBeVisible();
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 9 });
    fireEvent.pointerMove(window, { clientX: 114.5, pointerId: 9 });
    expect(screen.getByText("Snapped to silence.")).toBeVisible();
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 10 });
    fireEvent.pointerMove(window, { clientX: 104.5, pointerId: 10, altKey: true });
    expect(screen.queryByText(/Snapped to/)).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onCommit).not.toHaveBeenCalled();
  });
});

it.each(["approximate", "provider", "manual"] as const)("keeps the Word timing description accurate for %s words", timingSource => {
  renderStrip({cue:{...cue,words:cue.words.map(word=>({...word,timingSource}))}});
  const description=timingSource==="approximate"?"Approximate word timing":"Stored word timing";
  expect(screen.getByText("Word timing",{exact:true})).toHaveAttribute("title",description);
  expect(screen.getByText("Word timing",{exact:true})).toHaveAttribute("aria-description",description);
});
