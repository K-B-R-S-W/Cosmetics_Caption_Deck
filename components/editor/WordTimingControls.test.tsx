// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { createProjectDocument, fromTranscriptionResult } from "@/lib/captions";
import { WordTimingControls, describeWordTiming } from "./WordTimingControls";

function documentWithCue() {
  const cues = fromTranscriptionResult([{ s: 0, e: 1, t: "one two three" }], (() => {
    let id = 0;
    return () => `id-${++id}`;
  })());
  return createProjectDocument({ cues, selectedCueId: cues[0].id });
}

describe("WordTimingControls", () => {
  it("uses compact unique labels and formats signed offset and two-decimal speed", () => {
    const document = documentWithCue();
    render(<WordTimingControls document={document} selectedCue={document.cues[0]}
      scope="global" highlightMode="active-word" dispatch={vi.fn()} />);
    expect(screen.getByLabelText("Offset (ms)")).toHaveValue(0);
    expect(screen.getByText("+", { exact: true })).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByLabelText("Speed multiplier")).toHaveAttribute("value", "1.00");
    expect(screen.getByLabelText("Word timing offset")).toHaveAttribute("type", "range");
    expect(screen.getByLabelText("Word speed")).toHaveAttribute("type", "range");
    expect(screen.getByText("Offset", { exact: true })).toBeVisible();
    expect(screen.getByText("Speed", { exact: true })).toBeVisible();
  });

  it("reserves token spacing for positive prefixes and omits the prefix for negatives", () => {
    const zero = documentWithCue();
    const { rerender } = render(<WordTimingControls document={zero} selectedCue={zero.cues[0]}
      scope="global" highlightMode="active-word" dispatch={vi.fn()} />);
    expect(screen.getByText("+", { exact: true })).toBeVisible();

    const positive = documentWithCue();
    positive.wordTiming = { offsetMs: 120, speed: 1 };
    rerender(<WordTimingControls document={positive} selectedCue={positive.cues[0]}
      scope="global" highlightMode="active-word" dispatch={vi.fn()} />);
    expect(screen.getByText("+", { exact: true })).toBeVisible();
    expect(screen.getByLabelText("Offset (ms)")).toHaveValue(120);

    const negative = documentWithCue();
    negative.wordTiming = { offsetMs: -120, speed: 1 };
    rerender(<WordTimingControls document={negative} selectedCue={negative.cues[0]}
      scope="global" highlightMode="active-word" dispatch={vi.fn()} />);
    expect(screen.queryByText("+", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Offset (ms)")).toHaveValue(-120);

    const css = readFileSync("app/styles.css", "utf8");
    expect(css).toMatch(
      /\.cd-word-timing-control\s+\.cd-signed-offset:has\(> span\)\s*>\s*input\s*\{[^}]*padding-left:\s*var\(--sp-3\)/s,
    );
  });
  it("dispatches global slider changes with one interaction id and supports numeric input", () => {
    const dispatch = vi.fn();
    const document = documentWithCue();
    render(<WordTimingControls document={document} selectedCue={document.cues[0]}
      scope="global" highlightMode="active-word" dispatch={dispatch} />);
    const slider = screen.getByLabelText("Word timing offset");
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: "100" } });
    fireEvent.change(slider, { target: { value: "120" } });
    fireEvent.pointerUp(slider);
    const commands = dispatch.mock.calls.map(([command]) => command);
    expect(commands[0]).toMatchObject({ type: "setGlobalWordTiming", interactionId: expect.any(String) });
    expect(commands[1].interactionId).toBe(commands[0].interactionId);
    fireEvent.change(screen.getByLabelText("Speed multiplier"), { target: { value: "0.8" } });
    expect(dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setGlobalWordTiming",
      wordTiming: { offsetMs: 0, speed: 0.8 },
    }));
  });

  it("uses selected-cue commands, shows override count and resets the override", () => {
    const dispatch = vi.fn();
    const document = documentWithCue();
    document.cues[0].wordTimingOverride = { offsetMs: 200, speed: 0.8 };
    render(<WordTimingControls document={document} selectedCue={document.cues[0]}
      scope="selected" highlightMode="sweep" dispatch={dispatch} />);
    expect(screen.getByText("This cue uses a word-timing override.")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Offset (ms)"), { target: { value: "150" } });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setCueWordTiming", cueId: document.cues[0].id,
    }));
    fireEvent.click(screen.getByRole("button", { name: "Reset selected cue timing" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "resetCueWordTiming", cueId: document.cues[0].id,
    });
  });

  it("reports collapsed words and explains that Off mode has no visible effect", () => {
    const document = documentWithCue();
    document.wordTiming = { offsetMs: 500, speed: 0.8 };
    render(<WordTimingControls document={document} selectedCue={document.cues[0]}
      scope="selected" highlightMode="off" dispatch={vi.fn()} />);
    expect(screen.getByText(/will not be highlighted before the caption ends/u)).toBeVisible();
    expect(screen.getByText("Word timing only affects Active word and Sweep modes.")).toBeVisible();
  });

  it("describes earlier, later, slower and faster settings", () => {
    expect(describeWordTiming(120, 0.8)).toBe("Highlight starts 120 ms later, and runs 25 percent slower.");
    expect(describeWordTiming(-80, 1.25)).toBe("Highlight starts 80 ms earlier, and runs 20 percent faster.");
  });
});
