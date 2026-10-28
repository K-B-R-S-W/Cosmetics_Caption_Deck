// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_CAPTION_POSITION } from "@/lib/captions/document";
import { VideoStage } from "./VideoStage";

describe("VideoStage caption positioning", () => {
  it("previews two-axis dragging and commits exactly once on pointer-up", () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const onPositionCommit = vi.fn();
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
        }}
        captionPosition={DEFAULT_CAPTION_POSITION}
        onPositionCommit={onPositionCommit}
      />,
    );
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    Object.defineProperty(canvas, "setPointerCapture", { value: vi.fn() });
    Object.defineProperty(canvas, "releasePointerCapture", { value: vi.fn() });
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

    fireEvent.pointerDown(canvas, { clientX: 270, clientY: 600, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 540, clientY: 1_200, pointerId: 1 });
    expect(onPositionCommit).not.toHaveBeenCalled();
    expect(screen.getByText("X 100% · Y 100%")).toBeTruthy();
    fireEvent.pointerUp(canvas, { clientX: 540, clientY: 1_200, pointerId: 1 });
    expect(onPositionCommit).toHaveBeenCalledOnce();
    expect(onPositionCommit).toHaveBeenCalledWith({
      ...DEFAULT_CAPTION_POSITION,
      x: 1,
      y: 1,
    });
  });

  it("cancels a live drag with Escape", () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const onPositionCommit = vi.fn();
    const { container } = render(
      <VideoStage
        videoFile={null}
        videoRef={createRef<HTMLVideoElement>()}
        captions={[]}
        captionStyle={{
          lay: "over", fs: 0.055, fc: "white", sc: "black", sw: 0.18,
          bold: true, bar: 0.22, pill: false,
        }}
        captionPosition={DEFAULT_CAPTION_POSITION}
        onPositionCommit={onPositionCommit}
      />,
    );
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    Object.defineProperty(canvas, "setPointerCapture", { value: vi.fn() });
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      top: 0, bottom: 100, left: 0, right: 100, width: 100, height: 100,
      x: 0, y: 0, toJSON: () => ({}),
    });
    fireEvent.pointerDown(canvas, { clientX: 25, clientY: 25, pointerId: 1 });
    fireEvent.keyDown(canvas, { key: "Escape" });
    expect(onPositionCommit).not.toHaveBeenCalled();
    expect(screen.queryByText(/X 25%/)).toBeNull();
  });
});

it("source-unavailable frame preview cannot start position dragging",()=>{
 const commit=vi.fn();const {container}=render(<VideoStage sourceUnavailable videoFile={null} videoRef={createRef<HTMLVideoElement>()} captions={[]} captionStyle={{lay:"over",fs:0.055,fc:"white",sc:"black",sw:0.18,bold:true,bar:0.22,pill:false}} captionPosition={DEFAULT_CAPTION_POSITION} onPositionCommit={commit}/>);
 const canvas=container.querySelector("canvas")!;expect(canvas.getAttribute("tabindex")).toBe("-1");expect(canvas.getAttribute("data-caption-drag")).toBe("disabled");
 fireEvent.pointerDown(canvas,{clientX:25,clientY:25,pointerId:1});fireEvent.pointerUp(canvas,{pointerId:1});expect(commit).not.toHaveBeenCalled();
});
