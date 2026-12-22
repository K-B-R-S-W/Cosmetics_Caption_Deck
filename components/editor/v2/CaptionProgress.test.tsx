// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatElapsed, generatingStep, stepLabel } from "./CaptionProgress";
import { EditorToasts, SETTLE_MS } from "./EditorToasts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("caption progress steps", () => {
  it.each([
    ["uploading", false, 0],
    ["transcribing", false, 1],
    ["waiting", false, 1],
    ["retrying", false, 1],
    ["done", true, 2],
    ["idle", true, 2],
    ["idle", false, null],
    ["failed", false, null],
    ["cancelled", false, null],
  ])("%s, aligning=%s -> %s", (state, aligning, expected) => {
    expect(generatingStep(state, aligning)).toBe(expected);
  });

  it("names each step in a few words", () => {
    expect(stepLabel("uploading", 0, false)).toBe("Preparing audio");
    expect(stepLabel("transcribing", 1, false)).toBe("Writing captions");
    expect(stepLabel("waiting", 1, false)).toBe("Waiting for a slot");
    expect(stepLabel("retrying", 1, false)).toBe("Trying again");
    expect(stepLabel("done", 2, false)).toBe("Timing each word");
    expect(stepLabel("done", 2, true)).toBe("Timing words, export is open");
  });

  it("formats the time so far", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(62_400)).toBe("1:02");
  });
});

type Props = React.ComponentProps<typeof EditorToasts>;
const base: Props = {
  exportNotice: null,
  onDismissExport: () => undefined,
  exportProgress: null,
  transcriptionState: "idle",
  transcriptionError: null,
  onRetryTranscription: null,
  lookupFailed: false,
  onRetryLookup: () => undefined,
  timingFailed: false,
  onDismissTiming: () => undefined,
  captionNotice: null,
  onDismissCaptionNotice: () => undefined,
  storedMedia: { phase: "idle" } as Props["storedMedia"],
  onDismissStoredMedia: () => undefined,
  alignmentInProgress: false,
  exportUnlocked: false,
  onCancelTranscription: null,
  onExportWithoutTiming: null,
};
const pill = () => screen.queryByTestId("caption-progress");

describe("caption progress notification", () => {
  beforeEach(() => vi.useFakeTimers());

  it("follows the run in one notification, then says captions are ready", () => {
    const cancel = vi.fn();
    const exportNow = vi.fn();
    const view = render(<EditorToasts {...base} transcriptionState="uploading" onCancelTranscription={cancel} />);
    const first = pill();
    expect(first).toHaveProperty("textContent", expect.stringContaining("Preparing audio"));
    expect(first?.textContent).toContain("step 1 of 3");

    view.rerender(<EditorToasts {...base} transcriptionState="transcribing" onCancelTranscription={cancel} />);
    expect(pill()).toBe(first);
    expect(pill()?.textContent).toContain("Writing captions");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalledOnce();

    // Captions are written; word timing has not reported in yet, so it holds the step.
    view.rerender(<EditorToasts {...base} transcriptionState="done" onExportWithoutTiming={exportNow} />);
    expect(pill()).toBe(first);
    expect(pill()?.textContent).toContain("Writing captions");
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();

    view.rerender(<EditorToasts {...base} transcriptionState="done" alignmentInProgress onExportWithoutTiming={exportNow} />);
    expect(pill()).toBe(first);
    expect(pill()?.textContent).toContain("Timing each word");
    fireEvent.click(screen.getByRole("button", { name: "Export without word timing" }));
    expect(exportNow).toHaveBeenCalledOnce();

    view.rerender(<EditorToasts {...base} transcriptionState="done" alignmentInProgress exportUnlocked onExportWithoutTiming={exportNow} />);
    expect(pill()?.textContent).toContain("Timing words, export is open");
    expect(screen.queryByRole("button", { name: "Export without word timing" })).toBeNull();

    view.rerender(<EditorToasts {...base} transcriptionState="done"
      exportNotice={{ type: "success", message: "Word timing ready" }} />);
    expect(pill()).toBe(first);
    expect(pill()?.textContent).toBe("✓Captions ready. Review them before exporting.");
    // The finished notification already says it; no second one.
    expect(screen.queryByText("Word timing ready")).toBeNull();
  });

  it("says captions are ready when no word timing follows", () => {
    const view = render(<EditorToasts {...base} transcriptionState="transcribing" />);
    view.rerender(<EditorToasts {...base} transcriptionState="done" />);
    expect(pill()?.textContent).toContain("Writing captions");
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    expect(pill()?.textContent).toContain("Captions ready");
  });

  it("leaves no progress behind when transcription fails or is cancelled", () => {
    const view = render(<EditorToasts {...base} transcriptionState="transcribing" />);
    view.rerender(<EditorToasts {...base} transcriptionState="failed" />);
    expect(pill()).toBeNull();
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    expect(pill()).toBeNull();
    expect(screen.getByText("Transcription failed")).toBeTruthy();

    view.rerender(<EditorToasts {...base} transcriptionState="transcribing" />);
    expect(pill()?.textContent).toContain("Writing captions");
    view.rerender(<EditorToasts {...base} transcriptionState="cancelled" />);
    expect(pill()).toBeNull();
    expect(screen.getByText("Transcription cancelled")).toBeTruthy();
  });

  it("shows again for the next run after the last one closed", () => {
    const view = render(<EditorToasts {...base} transcriptionState="done" alignmentInProgress />);
    view.rerender(<EditorToasts {...base} transcriptionState="done" />);
    expect(pill()?.textContent).toContain("Captions ready");
    // Its own timer closes it, then the exit finishes.
    act(() => { vi.advanceTimersByTime(4_000); });
    act(() => { vi.advanceTimersByTime(200); });
    expect(pill()).toBeNull();
    view.rerender(<EditorToasts {...base} transcriptionState="uploading" />);
    expect(pill()?.textContent).toContain("Preparing audio");
  });
});
