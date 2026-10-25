// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_CAPTION_TRANSITION,
  createProjectDocument,
  fromTranscriptionResult,
} from "@/lib/captions";
import { TransitionInspector } from "./TransitionInspector";

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

function selectedDocument() {
  const cue = fromTranscriptionResult([
    { s: 0, e: 2, t: "Hello ආයුබෝවන්" },
  ], (() => {
    let index = 0;
    return () => `transition-${++index}`;
  })())[0];
  return createProjectDocument({ cues: [cue], selectedCueId: cue.id });
}

describe("TransitionInspector", () => {
  it("groups twenty-two keyboard-operable cards with a non-color selected mark", () => {
    const dispatch = vi.fn();
    render(
      <TransitionInspector
        document={selectedDocument()}
        dispatch={dispatch}
        reducedMotionPreview={false}
        onReducedMotionPreviewChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("group", { name: "Caption entrances" })).toBeVisible();
    const cards = screen.getAllByRole("button", { name: /caption entrance/u });
    expect(cards).toHaveLength(22);
    for (const group of ["Fades", "Slides", "Zooms", "Text reveal", "Playful"]) {
      expect(screen.getByRole("heading", { name: group })).toBeVisible();
    }
    expect(screen.getByRole("button", { name: "None caption entrance, selected" }))
      .toHaveAttribute("aria-pressed", "true");
    const fade = screen.getByRole("button", { name: "Fade caption entrance" });
    fade.focus();
    fireEvent.keyDown(fade, { key: "Enter" });
    fireEvent.click(fade);
    expect(dispatch).toHaveBeenCalledWith({
      type: "setGlobalTransition",
      transition: { ...DEFAULT_CAPTION_TRANSITION, effect: "fade" },
      interactionId: undefined,
    });
    expect(screen.getByRole("button", { name: "Typewriter caption entrance" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Word by word caption entrance" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Compact emphasis caption entrance" }))
      .toHaveTextContent("CaptionDeck definition");
  });

  it("explains whole-word legacy reveal on the typewriter card", () => {
    const document = selectedDocument();
    document.globalStyle = {
      ...document.globalStyle,
      sinhalaRendering: "fm-abhaya",
      sinhalaFontFamily: "fm-abhaya",
    };
    render(
      <TransitionInspector
        document={document}
        dispatch={vi.fn()}
        reducedMotionPreview={false}
        onReducedMotionPreviewChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Typewriter caption entrance" }))
      .toHaveTextContent("Legacy words reveal whole");
  });

  it("announces the plain-fade fallback when canvas filters are unavailable", () => {
    render(
      <TransitionInspector
        document={selectedDocument()}
        dispatch={vi.fn()}
        reducedMotionPreview={false}
        onReducedMotionPreviewChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Blur in caption entrance" }))
      .toHaveTextContent("Fade fallback");
  });

  it("shows the effective entrance when a short cue applies the 50 percent cap", () => {
    const document = selectedDocument();
    document.cues[0] = { ...document.cues[0], endMs: document.cues[0].startMs + 300 };
    document.transition = { effect: "slide-down", entranceDurationMs: 600, speed: 0.5 };
    render(
      <TransitionInspector
        document={document}
        dispatch={vi.fn()}
        reducedMotionPreview={false}
        onReducedMotionPreviewChange={vi.fn()}
      />,
    );
    expect(screen.getByText(/Effective entrance:/u)).toHaveTextContent(
      "Effective entrance: 150 ms for the selected cue",
    );
  });

  it("applies selected-cue overrides and resets to Global", () => {
    const dispatch = vi.fn();
    const document = selectedDocument();
    render(
      <TransitionInspector
        document={document}
        dispatch={dispatch}
        reducedMotionPreview={false}
        onReducedMotionPreviewChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Selected cue" }));
    fireEvent.click(screen.getByRole("button", { name: "Soft rise caption entrance" }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setCueTransition",
      cueId: document.selectedCueId,
      transition: expect.objectContaining({ effect: "soft-rise" }),
    }));
    fireEvent.click(screen.getByRole("button", { name: "Reset selected cue" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "resetCueTransition",
      cueId: document.selectedCueId,
    });
  });

  it("shows numeric duration and speed, a 1x tick, and keyboard range changes", () => {
    const dispatch = vi.fn();
    const { container } = render(
      <TransitionInspector
        document={selectedDocument()}
        dispatch={dispatch}
        reducedMotionPreview={false}
        onReducedMotionPreviewChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("slider", { name: /Entrance duration/u }))
      .toHaveValue("600");
    expect(screen.getByText("600 ms")).toBeVisible();
    const speed = screen.getByRole("slider", { name: /Animation speed/u });
    expect(screen.getByText("1x", { selector: "output" })).toBeVisible();
    expect(container.querySelector('option[label="1x"]')).toBeTruthy();
    fireEvent.change(speed, { target: { value: "1.1" } });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setGlobalTransition",
      transition: expect.objectContaining({ speed: 1.1 }),
    }));
  });

  it("keeps reduced motion as preview-only state", () => {
    const onChange = vi.fn();
    const dispatch = vi.fn();
    render(
      <TransitionInspector
        document={selectedDocument()}
        dispatch={dispatch}
        reducedMotionPreview={false}
        onReducedMotionPreviewChange={onChange}
      />,
    );
    fireEvent.click(screen.getByLabelText("Reduced-motion preview"));
    expect(onChange).toHaveBeenCalledWith(true);
    expect(dispatch).not.toHaveBeenCalled();
    expect(screen.getByText(/Exported MP4 files always use/u)).toBeVisible();
  });
});
