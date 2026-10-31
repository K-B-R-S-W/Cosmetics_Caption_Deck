// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  CAPTION_HIGHLIGHT_COLORS,
  createProjectDocument,
  fromTranscriptionResult,
} from "@/lib/captions";
import { DisplayInspector, visibleCueHasApproximateTiming } from "./DisplayInspector";

describe("DisplayInspector", () => {
  it("uses named swatches with a non-color selected state", () => {
    const dispatch = vi.fn();
    render(
      <DisplayInspector
        document={createProjectDocument()}
        dispatch={dispatch}
        wordGrouping="auto"
        onWordGroupingChange={vi.fn()}
      />,
    );
    const copper = screen.getByRole("button", {
      name: "Copper active-word color, selected",
    });
    expect(copper).toHaveAttribute("aria-pressed", "true");
    expect(copper).toHaveTextContent("✓");
    fireEvent.click(screen.getByRole("button", { name: "Green active-word color" }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setHighlight",
      highlight: expect.objectContaining({
        activeWordTextColor: CAPTION_HIGHLIGHT_COLORS.green,
      }),
    }));
  });

  it("keeps Gradient disabled and labels the export-parity boundary", () => {
    render(
      <DisplayInspector
        document={createProjectDocument()}
        dispatch={vi.fn()}
        wordGrouping={null}
        onWordGroupingChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("radio", { name: "Solid" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Gradient — after export parity" }))
      .toBeDisabled();
    expect(screen.getAllByRole("radiogroup", { name: "Word grouping" }))
      .toHaveLength(1);
  });

  it("shows regrouping rejections beside the word-grouping control", () => {
    const cues = fromTranscriptionResult([{ s: 0, e: 1, t: "one two" }], () => "cue-id");
    const onWordGroupingChange = vi.fn(() => "The captions already use this word grouping.");
    render(
      <DisplayInspector
        document={createProjectDocument({ cues })}
        dispatch={vi.fn()}
        wordGrouping="auto"
        onWordGroupingChange={onWordGroupingChange}
      />,
    );

    fireEvent.click(screen.getByRole("radio", { name: "4" }));

    expect(onWordGroupingChange).toHaveBeenCalledWith(4);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The captions already use this word grouping.",
    );
  });

  it("dispatches box controls and reset through the highlight commands", () => {
    const dispatch = vi.fn();
    const document = createProjectDocument({
      highlight: {
        ...createProjectDocument().highlight,
        activeWordTextColor: CAPTION_HIGHLIGHT_COLORS.green,
      },
    });
    render(
      <DisplayInspector
        document={document}
        dispatch={dispatch}
        wordGrouping="auto"
        onWordGroupingChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText("Active-word box"));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setHighlight",
      highlight: expect.objectContaining({
        activeWordBox: expect.objectContaining({ enabled: true }),
      }),
    }));
    fireEvent.click(screen.getByRole("button", { name: "Reset highlight settings" }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "resetHighlight" });
  });

  it("switches keyboard-accessible modes and exposes only the matching controls", () => {
    const dispatch = vi.fn();
    const { rerender } = render(
      <DisplayInspector document={createProjectDocument()} dispatch={dispatch}
        wordGrouping="auto" onWordGroupingChange={vi.fn()} />,
    );
    const sweep = screen.getByRole("radio", { name: "Sweep" });
    sweep.focus();
    fireEvent.click(sweep);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setHighlight",
      highlight: expect.objectContaining({ mode: "sweep" }),
    }));

    const sweepDocument = createProjectDocument({
      highlight: { ...createProjectDocument().highlight, mode: "sweep" },
    });
    rerender(<DisplayInspector document={sweepDocument} dispatch={dispatch}
      wordGrouping="auto" onWordGroupingChange={vi.fn()} />);
    expect(screen.getByTestId("sweep-settings")).toBeInTheDocument();
    expect(screen.queryByTestId("active-word-settings")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Sweep base color")).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Left to right" })).toBeChecked();
    expect(screen.getByLabelText("Keep completed words filled")).toBeChecked();
  });

  it("dispatches sweep controls and coalesces a slider interaction id", () => {
    const dispatch = vi.fn();
    const document = createProjectDocument({
      highlight: { ...createProjectDocument().highlight, mode: "sweep" },
    });
    render(<DisplayInspector document={document} dispatch={dispatch}
      wordGrouping="auto" onWordGroupingChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Green swept color" }));
    fireEvent.click(screen.getByLabelText("Match caption fill"));
    fireEvent.click(screen.getByRole("radio", { name: "Right to left" }));
    fireEvent.click(screen.getByLabelText("Keep completed words filled"));
    const softness = screen.getByLabelText(/Edge softness:/u);
    fireEvent.pointerDown(softness);
    fireEvent.change(softness, { target: { value: "0.2" } });
    fireEvent.change(softness, { target: { value: "0.3" } });
    fireEvent.pointerUp(softness);

    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setHighlight",
      highlight: expect.objectContaining({ sweptColor: CAPTION_HIGHLIGHT_COLORS.green }),
    }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setHighlight",
      highlight: expect.objectContaining({ direction: "rtl" }),
    }));
    const sliderCommands = dispatch.mock.calls.map(([command]) => command)
      .filter((command) => command.highlight?.featherEm === 0.2 || command.highlight?.featherEm === 0.3);
    expect(sliderCommands).toHaveLength(2);
    expect(sliderCommands[0].interactionId).toBeTruthy();
    expect(sliderCommands[1].interactionId).toBe(sliderCommands[0].interactionId);
  });

  it("edits and resets a selected cue override with accessible scope controls", () => {
    const dispatch = vi.fn();
    const cues = fromTranscriptionResult([{ s: 0, e: 1, t: "Selected cue" }], () => "selected-id");
    const document = createProjectDocument({ cues, selectedCueId: cues[0].id });
    render(<DisplayInspector document={document} dispatch={dispatch}
      wordGrouping="auto" onWordGroupingChange={vi.fn()} />);
    const selectedScope = screen.getByRole("radio", { name: "Selected cue" });
    selectedScope.focus();
    fireEvent.click(selectedScope);
    expect(selectedScope).toBeChecked();
    expect(screen.getByText("This cue currently uses the Global highlight settings.")).toBeVisible();
    fireEvent.click(screen.getByRole("radio", { name: "Sweep" }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setCueHighlight",
      cueId: cues[0].id,
      highlight: expect.objectContaining({ mode: "sweep" }),
    }));
  });

  it("caps the softness control at 0.5 without changing a stored higher value", () => {
    const document = createProjectDocument({
      highlight: { ...createProjectDocument().highlight, mode: "sweep", featherEm: 0.8 },
    });
    render(<DisplayInspector document={document} dispatch={vi.fn()}
      wordGrouping="auto" onWordGroupingChange={vi.fn()} />);
    const softness = screen.getByLabelText(/Edge softness:/u);
    expect(softness).toHaveAttribute("max", "0.5");
    expect(softness).toHaveValue("0.5");
    expect(document.highlight.featherEm).toBe(0.8);
  });

  it("identifies approximate timing only for the visible cue", () => {
    const document = createProjectDocument({
      cues: fromTranscriptionResult([
        { s: 0, e: 1, t: "Approximate cue" },
        { s: 2, e: 3, t: "Later cue" },
      ], (() => {
        let id = 0;
        return () => `id-${++id}`;
      })()),
    });
    document.cues[1].words = document.cues[1].words.map((word) => ({
      ...word,
      timingSource: "provider",
    }));
    expect(visibleCueHasApproximateTiming(document, 500)).toBe(true);
    expect(visibleCueHasApproximateTiming(document, 1_500)).toBe(false);
    expect(visibleCueHasApproximateTiming(document, 2_500)).toBe(false);
    document.selectedCueId = document.cues[0].id;
    document.cues[0].highlightOverride = {
      ...document.highlight,
      mode: "off",
    };
    expect(visibleCueHasApproximateTiming(document, 500)).toBe(false);
  });
});
