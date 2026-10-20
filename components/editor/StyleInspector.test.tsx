// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createProjectDocument, fromTranscriptionResult } from "@/lib/captions";
import { StyleInspector } from "./StyleInspector";

vi.mock("@/lib/renderer/canvasRenderer", () => ({ paintFrame: vi.fn() }));

afterEach(() => document.body.replaceChildren());
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

function documentWithSelection() {
  const cues = fromTranscriptionResult([{ s: 0, e: 1, t: "සිංහල Caption" }], () => "stable");
  return createProjectDocument({ cues, selectedCueId: cues[0].id });
}

describe("StyleInspector", () => {
  it("provides keyboard-operable Styles/Fonts and Global/Selected scope groups", () => {
    render(<StyleInspector document={documentWithSelection()} dispatch={vi.fn()} />);
    expect(screen.getByRole("radiogroup", { name: "Caption style section" })).toBeVisible();
    expect(screen.getByRole("radiogroup", { name: "Caption style scope" })).toBeVisible();
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));
    expect(screen.getByLabelText("Font family")).toBeVisible();
    expect(screen.getByText(/Italic unavailable/)).toBeVisible();
  });

  it("dispatches a selected-cue override and whole-cue reset", () => {
    const dispatch = vi.fn();
    const document = documentWithSelection();
    render(<StyleInspector document={document} dispatch={dispatch} />);
    fireEvent.click(screen.getByRole("radio", { name: "Selected cue" }));
    fireEvent.change(screen.getByLabelText(/Fill/u), { target: { value: "#123456" } });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setCueStyleProperty",
      cueId: document.cues[0].id,
      property: "fillColor",
      value: "#123456",
    }));
    fireEvent.click(screen.getByRole("button", { name: "Reset selected cue to Global" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "resetCueStyle",
      cueId: document.cues[0].id,
    });
  });

  it.each(["light", "dark"])("renders the full control surface in %s theme", (theme) => {
    document.documentElement.dataset.theme = theme;
    const { container } = render(<StyleInspector document={documentWithSelection()} dispatch={vi.fn()} />);
    expect(container.querySelector(".cd-style-preview")).toBeInTheDocument();
    expect(screen.getByLabelText(/Maximum line width/u)).toBeInTheDocument();
    expect(screen.getByLabelText(/Background opacity/u)).toBeInTheDocument();
  });
});
