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
    onSeek: vi.fn(),
    onSelectCue: vi.fn(),
    onZoomChange: vi.fn(),
    onAdd: vi.fn(),
    onDelete: vi.fn(),
    onMoveCue: vi.fn(),
    onResizeCue: vi.fn(),
    onNudgeCue: vi.fn(),
    onSetCueTiming: vi.fn(() => null),
    onResetCueTiming: vi.fn(() => null),
    onSplitCue: vi.fn(),
    onMergeCue: vi.fn(),
    onDuplicateCue: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<Timeline {...props} />) };
}

describe("Timeline interactions", () => {
  it.each([
    ["1 caption", [cues[0]]],
    ["2 captions", cues],
  ])("shows %s in the timeline meta", (label, timelineCues) => {
    renderTimeline({ cues: timelineCues });
    expect(screen.getByText(`${label} · 2.0s`)).toBeVisible();
  });

  it("zooms to editable words and restores zoom and scroll without a document callback", () => {
    const { props, container } = renderTimeline({ selectedCueId: "b" });
    const viewport = container.querySelector(".cd-timeline-viewport") as HTMLElement;
    viewport.scrollLeft = 15;
    fireEvent.click(screen.getByRole("button", { name: "Zoom to this caption" }));
    expect(screen.getByLabelText("Timeline zoom")).toHaveTextContent("306%");
    expect(screen.getByText("Caption zoomed into view.")).toBeVisible();
    expect(screen.queryByText("Zoom in to edit word timing.")).not.toBeInTheDocument();
    expect(props.onZoomChange).not.toHaveBeenCalled();
    expect(viewport.scrollLeft).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Back to previous zoom" }));
    expect(screen.getByLabelText("Timeline zoom")).toHaveTextContent("100%");
    expect(viewport.scrollLeft).toBe(15);
    expect(screen.getByText("Previous zoom and scroll restored.")).toBeVisible();
    expect(props.onZoomChange).not.toHaveBeenCalled();
  });

  it("clamps caption zoom and explains when the minimum chip width is unreachable", () => {
    const short = { ...cues[1], words: [{ ...cues[1].words[0], endMs: 1_230 }] };
    renderTimeline({ cues: [short], selectedCueId: short.id });
    fireEvent.click(screen.getByRole("button", { name: "Zoom to this caption" }));
    expect(screen.getByLabelText("Timeline zoom")).toHaveTextContent("2400%");
    expect(screen.getByRole("button", { name: "Zoom in timeline" })).toBeDisabled();
    expect(screen.getByText("Maximum zoom reached. Some words are still too short to edit here.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Back to previous zoom" })).toBeVisible();
  });

  it("zooms 40 ms words fully beyond 8x without a maximum-zoom warning", () => {
    const short = { ...cues[1], words: [{ ...cues[1].words[0], endMs: 1_240 }] };
    renderTimeline({ cues: [short], selectedCueId: short.id });
    fireEvent.click(screen.getByRole("button", { name: "Zoom to this caption" }));
    expect(screen.getByLabelText("Timeline zoom")).toHaveTextContent("2292%");
    expect(screen.getByText("Caption zoomed into view.")).toBeVisible();
    expect(screen.queryByText("Maximum zoom reached. Some words are still too short to edit here.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in timeline" }));
    expect(screen.getByLabelText("Timeline zoom")).toHaveTextContent("2400%");
    expect(screen.getByRole("button", { name: "Zoom in timeline" })).toBeDisabled();
  });

  it("keeps the zoom-click notice through its own zoom update and unchanged cue rerenders", () => {
    const { props, rerender } = renderTimeline({ selectedCueId: "b" });
    fireEvent.click(screen.getByRole("button", { name: "Zoom to this caption" }));
    expect(screen.getByText("Caption zoomed into view.")).toBeVisible();
    rerender(<Timeline {...props} currentTimeMs={100} cues={cues.map((cue) => ({
      ...cue, words: cue.words.map((word) => ({ ...word })),
    }))} />);
    expect(screen.getByText("Caption zoomed into view.")).toBeVisible();
  });

  describe.each(["zoom", "restore"] as const)("%s notice invalidation", (action) => {
    function showNotice() {
      const view = renderTimeline({ selectedCueId: "b" });
      fireEvent.click(screen.getByRole("button", { name: "Zoom to this caption" }));
      if (action === "restore") fireEvent.click(screen.getByRole("button", { name: "Back to previous zoom" }));
      const message = action === "restore" ? "Previous zoom and scroll restored." : "Caption zoomed into view.";
      expect(screen.getByText(message)).toBeVisible();
      return { ...view, message };
    }

    it("hides the notice when another caption with words is selected", () => {
      const { props, rerender, message } = showNotice();
      const other = { ...cues[0], words: [{ ...cues[1].words[0], id: "a-word", text: "Alpha", startMs: 500, endMs: 1_000 }] };
      rerender(<Timeline {...props} cues={[other, cues[1]]} selectedCueId="a" />);
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });

    const changes: Array<{ name: string; update: (cue: CaptionCue) => CaptionCue }> = [
      { name: "word text", update: (cue) => ({ ...cue, words: [{ ...cue.words[0], text: "Edited" }] }) },
      { name: "word timing", update: (cue) => ({ ...cue, words: [{ ...cue.words[0], startMs: 1_210 }] }) },
      { name: "split or regrouped words", update: (cue) => ({ ...cue, words: [
        { ...cue.words[0], endMs: 1_350 },
        { ...cue.words[0], id: "second-word", text: "second", startMs: 1_350 },
      ] }) },
      { name: "timing source", update: (cue) => ({ ...cue, words: [{ ...cue.words[0], timingSource: "manual" }] }) },
      { name: "cue bounds", update: (cue) => ({ ...cue, startMs: 1_190 }) },
    ];
    it.each(changes)("hides the notice after changing $name", ({ update }) => {
      const { props, rerender, message } = showNotice();
      rerender(<Timeline {...props} cues={[cues[0], update(cues[1])]} />);
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });

    it.each(["Zoom out timeline", "Zoom in timeline"])("clears the notice on %s", (name) => {
      const { message } = showNotice();
      fireEvent.click(screen.getByRole("button", { name }));
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });

    it("clears the notice on wheel zoom", () => {
      const { container, message } = showNotice();
      fireEvent.wheel(container.querySelector(".cd-timeline-viewport")!, { deltaY: -100, clientX: 100 });
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });

    it("hides the notice when document zoom changes outside caption zoom", () => {
      const { props, rerender, message } = showNotice();
      rerender(<Timeline {...props} zoom={2} />);
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });

    it.each([{ offsetMs: 100, speed: 1 }, { offsetMs: 0, speed: 0.8 }])("hides the notice when word timing controls change to %j", (wordTiming) => {
      const { props, rerender, message } = showNotice();
      rerender(<Timeline {...props} wordTiming={wordTiming} />);
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });
  });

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

  it("deletes a focused cue exactly once", () => {
    const { props } = renderTimeline({ selectedCueId: "a" });
    const first = screen.getByRole("button", { name: "Caption 1: Alpha full text" });
    const deleted = fireEvent.keyDown(first, { key: "Delete" });
    expect(deleted).toBe(false);
    expect(props.onDelete).toHaveBeenCalledOnce();
  });

  it("extends a range with Shift-click and Shift+Arrow while a range is active", () => {
    const { props } = renderTimeline({ selectedCueId: "a", rangeIds: ["a"] });
    const first = screen.getByRole("button", { name: "Caption 1: Alpha full text" });
    const second = screen.getByRole("button", { name: /Caption 2:/ });

    fireEvent.click(second, { shiftKey: true });
    expect(props.onSelectCue).toHaveBeenCalledWith("b", true);
    fireEvent.keyDown(first, { key: "ArrowRight", shiftKey: true });
    expect(props.onSelectCue).toHaveBeenCalledWith("b", true);
    expect(props.onNudgeCue).not.toHaveBeenCalled();
  });

  it("keeps Shift+Arrow nudge behavior unchanged without an active range", () => {
    const { props } = renderTimeline({ selectedCueId: "a" });
    fireEvent.keyDown(screen.getByRole("button", { name: "Caption 1: Alpha full text" }), {
      key: "ArrowRight",
      shiftKey: true,
    });
    expect(props.onNudgeCue).toHaveBeenCalledWith("a", 300);
  });

  it("exposes the range menu actions and marks every range cue non-visually", () => {
    const onRangeToEnd = vi.fn();
    const onStartRangeBetween = vi.fn();
    const onClearRange = vi.fn();
    renderTimeline({
      selectedCueId: "a",
      rangeIds: ["a", "b"],
      onRangeToEnd,
      onStartRangeBetween,
      onClearRange,
    });
    expect(screen.getByRole("button", { name: "Caption 1: Alpha full text" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Caption 2:/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Timing tools" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "From this caption to the end" }));
    fireEvent.click(screen.getByRole("button", { name: "Timing tools" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Between two captions" }));
    fireEvent.click(screen.getByRole("button", { name: "Timing tools" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Clear range" }));
    expect(onRangeToEnd).toHaveBeenCalledOnce();
    expect(onStartRangeBetween).toHaveBeenCalledOnce();
    expect(onClearRange).toHaveBeenCalledOnce();
  });

  it("renders the working Step 12 toolbar actions", () => {
    renderTimeline({ selectedCueId: "a" });
    for (const name of [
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
      if(name === "Shortcuts")fireEvent.click(screen.getByRole("button",{name:"Timing tools"}));
      expect(screen.getByRole(name === "Shortcuts" ? "menuitem" : "button", { name })).toBeInTheDocument();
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

  it("selects without seeking when a drag moves a caption", () => {
    const { props } = renderTimeline({ selectedCueId: "b" });
    const block = screen.getByRole("button", { name: /Caption 2:/ });

    fireEvent.pointerDown(block, { clientX: 100 });
    fireEvent.pointerMove(window, { clientX: 124 });
    fireEvent.pointerUp(window, { clientX: 124 });
    fireEvent.click(block);

    expect(props.onMoveCue).toHaveBeenCalledWith("b", 500);
    expect(props.onSelectCue).toHaveBeenCalledWith("b", false, false);
    expect(props.onSeek).not.toHaveBeenCalled();
  });

  it("selects without seeking when a resize handle drag ends on the caption", () => {
    const { props } = renderTimeline({ selectedCueId: "b" });
    const block = screen.getByRole("button", { name: /Caption 2:/ });
    const endHandle = screen.getByRole("separator", { name: "Resize end of caption 2" });

    fireEvent.pointerDown(endHandle, { clientX: 100 });
    fireEvent.pointerMove(window, { clientX: 124 });
    fireEvent.pointerUp(window, { clientX: 124 });
    fireEvent.click(block);

    expect(props.onResizeCue).toHaveBeenCalledWith("b", "end", 2_000);
    expect(props.onSeek).not.toHaveBeenCalled();
  });

  it("keeps the playhead fixed for keyboard nudges", () => {
    const { props } = renderTimeline({ selectedCueId: "a" });
    const first = screen.getByRole("button", { name: "Caption 1: Alpha full text" });

    fireEvent.keyDown(first, { key: "ArrowRight" });
    fireEvent.keyDown(first, { key: "ArrowLeft", shiftKey: true });

    expect(props.onNudgeCue).toHaveBeenCalledTimes(2);
    expect(props.onSeek).not.toHaveBeenCalled();
  });

  it("still seeks after a plain click without movement", () => {
    const { props } = renderTimeline({ selectedCueId: "b" });
    const block = screen.getByRole("button", { name: /Caption 2:/ });

    fireEvent.pointerDown(block, { clientX: 100 });
    fireEvent.pointerUp(window, { clientX: 100 });
    fireEvent.click(block);

    expect(props.onSelectCue).toHaveBeenCalledWith("b");
    expect(props.onSeek).toHaveBeenCalledWith(1_200);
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

  it("seeks by clicking, dragging, and using the accessible ruler keyboard", () => {
    Object.defineProperty(HTMLElement.prototype, "scrollTo", { value: vi.fn(), configurable: true });
    const { props, container } = renderTimeline({ currentTimeMs: 500 });
    const viewport = container.querySelector(".cd-timeline-viewport") as HTMLDivElement;
    const ruler = screen.getByRole("slider", { name: "Timeline seek" });
    Object.defineProperty(viewport, "scrollLeft", { value: 48, writable: true });
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({
      left: 100, right: 500, width: 400, top: 0, bottom: 72, height: 72,
      x: 100, y: 0, toJSON: () => ({}),
    });
    Object.defineProperty(ruler, "setPointerCapture", { value: vi.fn() });
    Object.defineProperty(ruler, "hasPointerCapture", { value: vi.fn(() => true) });

    fireEvent.pointerDown(ruler, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(ruler, { clientX: 124, pointerId: 1 });
    fireEvent.keyDown(ruler, { key: "ArrowRight" });
    fireEvent.keyDown(ruler, { key: "ArrowLeft", shiftKey: true });

    expect(props.onSeek).toHaveBeenNthCalledWith(1, 1_000);
    expect(props.onSeek).toHaveBeenNthCalledWith(2, 1_500);
    expect(props.onSeek).toHaveBeenNthCalledWith(3, 600);
    expect(props.onSeek).toHaveBeenNthCalledWith(4, 0);
    expect(ruler).toHaveAttribute("aria-valuetext", "0:01");
  });

  it("zooms with the wheel and pans with Shift+wheel", () => {
    const { props, container } = renderTimeline({ durationMs: 60_000 });
    const viewport = container.querySelector(".cd-timeline-viewport") as HTMLDivElement;
    Object.defineProperty(viewport, "clientWidth", { value: 600 });
    Object.defineProperty(viewport, "scrollLeft", { value: 300, writable: true });
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({
      left: 0, right: 600, width: 600, top: 0, bottom: 72, height: 72,
      x: 0, y: 0, toJSON: () => ({}),
    });

    fireEvent.wheel(viewport, { deltaY: -100, clientX: 200 });
    expect(props.onZoomChange).toHaveBeenCalledWith(1.1);

    fireEvent.wheel(viewport, { deltaY: 80, shiftKey: true });
    expect(viewport.scrollLeft).toBe(380);
    fireEvent.wheel(viewport, { deltaX: 40, deltaY: 0 });
    expect(viewport.scrollLeft).toBe(420);
  });

  it("ignores wheel zoom while a cue drag is active", () => {
    const { props, container } = renderTimeline({ selectedCueId: "b" });
    fireEvent.pointerDown(screen.getByRole("button", { name: /Caption 2:/ }), {
      clientX: 100,
    });
    fireEvent.wheel(container.querySelector(".cd-timeline-viewport")!, {
      deltaY: -100,
      clientX: 100,
    });
    expect(props.onZoomChange).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
  });

  it("documents undo and redo shortcuts without duplicate timeline buttons", () => {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      value() { this.setAttribute("open", ""); }, configurable: true,
    });
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
      value() { this.removeAttribute("open"); }, configurable: true,
    });
    renderTimeline();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Redo" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Timing tools" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Shortcuts" }));
    expect(screen.getByText("Ctrl/Cmd + Z")).toBeInTheDocument();
    expect(screen.getByText("Ctrl + Y or Ctrl/Cmd + Shift + Z")).toBeInTheDocument();
    expect(screen.getByText("Word chip Left / Right")).toBeInTheDocument();
    expect(screen.getByText("Word drag + Shift")).toBeInTheDocument();
    expect(screen.getByText("Word drag + Alt")).toBeInTheDocument();
  });

  it("keeps the word timing lane mounted and follows caption selection", () => {
    const { rerender, props } = renderTimeline();
    expect(screen.getByText("Select a caption to edit its word timing.")).toBeVisible();
    rerender(<Timeline {...props} selectedCueId="b" zoom={4} />);
    expect(screen.getByText("Automatic · 1 word")).toBeVisible();
    expect(screen.getByRole("button", { name: /Beta, start 1\.200 seconds/ })).toBeVisible();
  });
});
