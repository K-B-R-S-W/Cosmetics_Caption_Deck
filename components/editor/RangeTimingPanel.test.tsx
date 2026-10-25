// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { recalculateApproximateWords, type CaptionCue } from "@/lib/captions";
import { RangeTimingPanel } from "./RangeTimingPanel";

afterEach(cleanup);

function cue(id: string, startMs: number, endMs: number, text: string): CaptionCue {
  let sequence = 0;
  return recalculateApproximateWords(
    { id, startMs, endMs, text, words: [] },
    {},
    () => `${id}-word-${++sequence}`,
  );
}

const cues = [
  cue("a", 0, 800, "සිංහල වචන"),
  cue("b", 1_000, 1_800, "English words"),
  cue("c", 2_000, 3_000, "Mixed සිංහල text"),
];

function setup() {
  const onPreview = vi.fn();
  const onApply = vi.fn();
  const onCancel = vi.fn();
  const onReset = vi.fn();
  render(
    <RangeTimingPanel
      cues={cues}
      rangeIds={["a", "b", "c"]}
      videoDurationMs={4_000}
      onPreview={onPreview}
      onApply={onApply}
      onCancel={onCancel}
      onReset={onReset}
    />,
  );
  return { onPreview, onApply, onCancel, onReset };
}

describe("RangeTimingPanel", () => {
  it("announces the selection and previews without mutating its cue input", () => {
    const before = structuredClone(cues);
    const { onPreview } = setup();
    expect(screen.getByText(/3 captions selected/)).toHaveAttribute("aria-live", "polite");
    fireEvent.click(screen.getByRole("button", { name: "30 ms" }));
    expect(onPreview).toHaveBeenCalled();
    expect(cues).toEqual(before);
  });

  it("supports quick shift values, apply, reset, and cancel", () => {
    const { onApply, onCancel, onReset } = setup();
    fireEvent.click(screen.getByRole("button", { name: "100 ms" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      type: "shiftCues",
      deltaMs: 100,
    }));
    fireEvent.click(screen.getByRole("button", { name: "Shift earlier" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset range timing" }));
    expect(onReset).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Clear range" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("previews stretch anchors and reports the speed ratio", () => {
    const { onPreview } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Stretch / compress" }));
    const end = screen.getByRole("textbox", { name: "Range new end" });
    fireEvent.change(end, { target: { value: "3.300" } });
    expect(screen.getByText(/captions will play/i)).toBeInTheDocument();
    expect(onPreview).toHaveBeenLastCalledWith(expect.objectContaining({
      command: expect.objectContaining({ type: "stretchCues", newEndMs: 3_300 }),
    }));
  });

  it("blocks an invalid proposal and exposes the actionable error", () => {
    setup();
    fireEvent.change(screen.getByRole("textbox", { name: "Range shift amount" }), {
      target: { value: "5.000" },
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/latest allowed end/i);
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  });
});
