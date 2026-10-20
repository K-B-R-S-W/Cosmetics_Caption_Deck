// @vitest-environment jsdom

import { fireEvent, render } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { VideoStage } from "./VideoStage";

describe("VideoStage caption positioning", () => {
  it("converts vertical pointer dragging to the clamped normalized position", () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const onStyleChange = vi.fn();
    const { container } = render(
      <VideoStage
        videoFile={null}
        videoRef={createRef<HTMLVideoElement>()}
        captions={[]}
        captionStyle={{
          lay: "over",
          fs: 0.055,
          fc: "white",
          sc: "black",
          sw: 0.18,
          bold: true,
          bar: 0.22,
          pill: false,
          yPosition: 0.72,
        }}
        onStyleChange={onStyleChange}
      />,
    );
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    Object.defineProperty(canvas, "setPointerCapture", { value: vi.fn() });
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      top: 100,
      bottom: 1_100,
      left: 0,
      right: 540,
      width: 540,
      height: 1_000,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(canvas, { clientY: 600, pointerId: 1 });
    expect(onStyleChange).toHaveBeenLastCalledWith(expect.objectContaining({
      yPosition: 0.5,
    }));
    fireEvent.pointerMove(canvas, { clientY: 1_200, pointerId: 1 });
    expect(onStyleChange).toHaveBeenLastCalledWith(expect.objectContaining({
      yPosition: 0.95,
    }));
  });
});
