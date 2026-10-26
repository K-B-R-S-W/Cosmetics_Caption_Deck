// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CaptionCue } from "@/lib/captions";
import { CaptionTimingEditor } from "./CaptionTimingEditor";

afterEach(cleanup);

const cue: CaptionCue = {
  id: "cue-1",
  startMs: 12_345,
  endMs: 15_000,
  text: "Caption",
  words: [],
};

describe("CaptionTimingEditor", () => {
  it("commits seconds and m:ss.mmm on Enter as one timing pair", () => {
    const onCommit = vi.fn(() => null);
    render(<CaptionTimingEditor cue={cue} onCommit={onCommit} onReset={vi.fn(() => null)} />);
    fireEvent.change(screen.getByLabelText("Caption start time"), { target: { value: " 0:13,125 " } });
    fireEvent.change(screen.getByLabelText("Caption end time"), { target: { value: "16.250" } });
    fireEvent.keyDown(screen.getByLabelText("Caption end time"), { key: "Enter" });
    expect(onCommit).toHaveBeenCalledWith(13_125, 16_250);
  });

  it("commits on blur and restores without committing on Escape", () => {
    const onCommit = vi.fn(() => null);
    render(<CaptionTimingEditor cue={cue} onCommit={onCommit} onReset={vi.fn(() => null)} />);
    const start = screen.getByLabelText("Caption start time");
    fireEvent.change(start, { target: { value: "13.000" } });
    fireEvent.blur(start);
    expect(onCommit).toHaveBeenLastCalledWith(13_000, 15_000);

    fireEvent.change(start, { target: { value: "14.000" } });
    fireEvent.keyDown(start, { key: "Escape" });
    expect(start).toHaveValue("12.345");
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("adjusts fields by 30 ms with arrow keys and shows invalid input inline", () => {
    const onCommit = vi.fn(() => "That edit was not applied because it would create invalid caption timing.");
    render(<CaptionTimingEditor cue={cue} onCommit={onCommit} onReset={vi.fn(() => null)} />);
    const start = screen.getByLabelText("Caption start time");
    fireEvent.keyDown(start, { key: "ArrowUp" });
    expect(start).toHaveValue("12.375");
    fireEvent.change(start, { target: { value: "text" } });
    fireEvent.keyDown(start, { key: "Enter" });
    expect(screen.getByRole("alert")).toHaveTextContent("valid non-negative time");
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("explains reset availability and calls reset when timing changed", () => {
    const { rerender } = render(
      <CaptionTimingEditor cue={cue} onCommit={vi.fn(() => null)} onReset={vi.fn(() => null)} />,
    );
    expect(screen.getByRole("button", { name: "Reset timing" })).toBeDisabled();
    expect(screen.getByText(/recorded after the first manual timing edit/i)).toBeVisible();

    const onReset = vi.fn(() => null);
    rerender(
      <CaptionTimingEditor
        key="changed"
        cue={{ ...cue, startMs: 13_000, originalTiming: { startMs: 12_345, endMs: 15_000 } }}
        onCommit={vi.fn(() => null)}
        onReset={onReset}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reset timing" }));
    expect(onReset).toHaveBeenCalledOnce();
  });
});
