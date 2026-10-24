// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_CAPTION_POSITION,
  createProjectDocument,
  type CaptionCue,
} from "@/lib/captions/document";
import { PositionInspector } from "./PositionInspector";

const cue: CaptionCue = {
  id: "cue-1",
  startMs: 0,
  endMs: 1_000,
  text: "Caption",
  words: [],
};

function renderInspector(scope: "global" | "selected" = "global", selected = true) {
  const dispatch = vi.fn();
  const onScopeChange = vi.fn();
  const document = createProjectDocument({
    cues: [cue],
    selectedCueId: selected ? cue.id : null,
  });
  render(
    <PositionInspector
      document={document}
      scope={scope}
      onScopeChange={onScopeChange}
      dispatch={dispatch}
    />,
  );
  return { dispatch, onScopeChange };
}

describe("PositionInspector", () => {
  it("offers keyboard-operable presets and live normalized slider values", () => {
    const { dispatch } = renderInspector();
    const x = screen.getByRole("slider", { name: /X position/ });
    fireEvent.change(x, { target: { value: "35" } });
    expect(screen.getByText("35%")).toBeTruthy();
    fireEvent.keyUp(x, { key: "ArrowLeft" });
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "setPosition",
      position: { ...DEFAULT_CAPTION_POSITION, x: 0.35 },
    });
  });

  it("applies selected-caption changes as an override and resets to global", () => {
    const { dispatch } = renderInspector("selected");
    fireEvent.click(screen.getByRole("button", { name: "Top" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "setCuePosition",
      cueId: "cue-1",
      position: { ...DEFAULT_CAPTION_POSITION, x: 0.5, y: 0.2 },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset to global" }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "resetCuePosition", cueId: "cue-1" });
  });

  it("disables selected scope when no cue is selected", () => {
    renderInspector("global", false);
    expect(screen.getByRole("radio", { name: "Selected caption" })).toBeDisabled();
  });
});
