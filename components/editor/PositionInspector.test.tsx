// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_CAPTION_POSITION } from "@/lib/captions/document";
import { PositionInspector } from "./PositionInspector";

describe("PositionInspector", () => {
  it("offers keyboard-operable presets and live normalized slider values", () => {
    const dispatch = vi.fn();
    render(<PositionInspector position={DEFAULT_CAPTION_POSITION} dispatch={dispatch} />);

    const x = screen.getByRole("slider", { name: /X position/ });
    fireEvent.change(x, { target: { value: "35" } });
    expect(screen.getByText("35%")).toBeTruthy();
    fireEvent.keyUp(x, { key: "ArrowLeft" });
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "setPosition",
      position: { ...DEFAULT_CAPTION_POSITION, x: 0.35 },
    });

    fireEvent.click(screen.getByRole("button", { name: "Top" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "setPosition",
      position: { ...DEFAULT_CAPTION_POSITION, x: 0.5, y: 0.2 },
    });
  });

  it("commits clamp and safe-zone snapping as separate undoable commands", () => {
    const dispatch = vi.fn();
    render(<PositionInspector position={DEFAULT_CAPTION_POSITION} dispatch={dispatch} />);
    fireEvent.click(screen.getByLabelText("Keep the complete caption inside the frame"));
    fireEvent.click(screen.getByLabelText("Snap near safe-zone boundaries"));

    expect(dispatch.mock.calls).toEqual([
      [{ type: "setPosition", position: {
        ...DEFAULT_CAPTION_POSITION,
        clampToFrame: false,
      } }],
      [{ type: "setPosition", position: {
        ...DEFAULT_CAPTION_POSITION,
        snapToSafeZone: true,
      } }],
    ]);
  });
});
