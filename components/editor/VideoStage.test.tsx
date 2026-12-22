// @vitest-environment jsdom

import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_CAPTION_POSITION } from "@/lib/captions/document";
import { paintFrame } from "@/lib/renderer/canvasRenderer";
import { VideoStage } from "./VideoStage";

vi.mock("@/lib/renderer/canvasRenderer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/renderer/canvasRenderer")>()),
  paintFrame: vi.fn(() => ({ captionPlacement: null })),
  paintSafeZone: vi.fn(),
}));

const captionStyle = {
  lay: "over" as const,
  fs: 0.055,
  fc: "white",
  sc: "black",
  sw: 0.18,
  bold: true,
  bar: 0.22,
  pill: false,
};

function frameRect(left = 0, top = 0, width = 100, height = 100) {
  return {
    top, bottom: top + height, left, right: left + width, width, height,
    x: left, y: top, toJSON: () => ({}),
  };
}

function installPointerGeometry(canvas: HTMLCanvasElement) {
  Object.defineProperty(canvas, "setPointerCapture", { configurable: true, value: vi.fn() });
  Object.defineProperty(canvas, "releasePointerCapture", { configurable: true, value: vi.fn() });
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(frameRect());
}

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
        captionStyle={captionStyle}
        captionPosition={DEFAULT_CAPTION_POSITION}
        onPositionCommit={onPositionCommit}
      />,
    );
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    installPointerGeometry(canvas);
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
        captionStyle={captionStyle}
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

it("shows canvas-aligned DOM guides only during mouse and touch position drags", () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const { container } = render(
    <VideoStage videoFile={null} videoRef={createRef<HTMLVideoElement>()}
      captions={[]} captionStyle={captionStyle} captionPosition={DEFAULT_CAPTION_POSITION} />,
  );
  const canvas = container.querySelector("canvas")!;
  const canvasContainer = container.querySelector(".cd-canvas-container")!;
  const guides = container.querySelector(".cd-center-guides") as HTMLElement;
  installPointerGeometry(canvas);
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(frameRect(30, 40, 100, 200));
  vi.spyOn(canvasContainer, "getBoundingClientRect").mockReturnValue(frameRect(10, 15, 180, 260));

  expect(guides.getAttribute("data-visible")).toBe("false");
  fireEvent.pointerDown(canvas, { clientX: 80, clientY: 140, pointerId: 2, pointerType: "mouse" });
  // A press is not a drag until it moves a few pixels, so the guides wait for that.
  expect(guides.getAttribute("data-visible")).toBe("false");
  fireEvent.pointerMove(canvas, { clientX: 80, clientY: 146, pointerId: 2, pointerType: "mouse" });
  expect(guides.getAttribute("data-visible")).toBe("true");
  expect(guides.style.cssText).toContain("left: 20px");
  expect(guides.style.cssText).toContain("top: 25px");
  expect(guides.style.cssText).toContain("width: 100px");
  expect(guides.style.cssText).toContain("height: 200px");
  fireEvent.pointerCancel(canvas, { pointerId: 2, pointerType: "mouse" });
  expect(guides.getAttribute("data-visible")).toBe("false");

  fireEvent.pointerDown(canvas, { clientX: 80, clientY: 140, pointerId: 3, pointerType: "touch" });
  fireEvent.pointerMove(canvas, { clientX: 86, clientY: 140, pointerId: 3, pointerType: "touch" });
  expect(guides.getAttribute("data-visible")).toBe("true");
  fireEvent.pointerUp(canvas, { pointerId: 3, pointerType: "touch" });
  expect(guides.getAttribute("data-visible")).toBe("false");
});

it("activates each axis from the placed caption centre and appends a short readout label", () => {
  let animationFrame: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
    animationFrame = callback;
    return 1;
  }));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const context = { fillStyle: "", fillRect: vi.fn(), beginPath: vi.fn(), stroke: vi.fn() };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  const video = document.createElement("video");
  Object.defineProperties(video, {
    videoWidth: { configurable: true, value: 1_000 },
    videoHeight: { configurable: true, value: 2_000 },
    currentTime: { configurable: true, value: 0 },
  });
  const videoRef = { current: video };
  vi.mocked(paintFrame).mockReturnValue({
    captionPlacement: {
      centerX: 500, centerY: 1_200, bounds: frameRect(450, 1_150, 100, 100),
      safeZone: { ratio: "9:16", approval: "existing", label: "platform safe zone", rect: { left: 0, top: 0, right: 1, bottom: 1 } },
      outsideSafeZone: false, snapped: false,
    },
  });
  const { container } = render(
    <VideoStage videoFile={new File([], "video.mp4")} videoRef={videoRef}
      captions={[]} captionStyle={captionStyle} captionPosition={DEFAULT_CAPTION_POSITION} />,
  );
  const canvas = container.querySelector("canvas")!;
  const guides = container.querySelector(".cd-center-guides")!;
  installPointerGeometry(canvas);
  fireEvent.pointerDown(canvas, { clientX: 50, clientY: 60, pointerId: 1 });
  fireEvent.pointerMove(canvas, { clientX: 50, clientY: 66, pointerId: 1 });
  act(() => animationFrame?.(0));
  expect(guides.getAttribute("data-horizontal-centered")).toBe("true");
  expect(guides.getAttribute("data-vertical-centered")).toBe("false");
  expect(screen.getByText(/Centred horizontally/)).toBeTruthy();

  vi.mocked(paintFrame).mockReturnValue({
    captionPlacement: {
      centerX: 500, centerY: 1_000, bounds: frameRect(450, 950, 100, 100),
      safeZone: { ratio: "9:16", approval: "existing", label: "platform safe zone", rect: { left: 0, top: 0, right: 1, bottom: 1 } },
      outsideSafeZone: false, snapped: false,
    },
  });
  fireEvent.pointerMove(canvas, { clientX: 51, clientY: 50, pointerId: 1 });
  act(() => animationFrame?.(1));
  expect(guides.getAttribute("data-horizontal-centered")).toBe("true");
  expect(guides.getAttribute("data-vertical-centered")).toBe("true");
  expect(screen.getByText(/Centred both axes/)).toBeTruthy();
  expect(context.beginPath).not.toHaveBeenCalled();
  expect(context.stroke).not.toHaveBeenCalled();
});

it("a click or a small wobble on the video moves nothing; a drag commits once", () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const commit = vi.fn();
  const { container } = render(
    <VideoStage videoFile={null} videoRef={createRef<HTMLVideoElement>()}
      captions={[]} captionStyle={captionStyle} captionPosition={DEFAULT_CAPTION_POSITION} onPositionCommit={commit} />,
  );
  const canvas = container.querySelector("canvas")!;
  installPointerGeometry(canvas);
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(frameRect(0, 0, 100, 200));
  fireEvent.pointerDown(canvas, { clientX: 20, clientY: 30, pointerId: 1 });
  fireEvent.pointerUp(canvas, { clientX: 20, clientY: 30, pointerId: 1 });
  fireEvent.pointerDown(canvas, { clientX: 20, clientY: 30, pointerId: 2 });
  fireEvent.pointerMove(canvas, { clientX: 22, clientY: 31, pointerId: 2 });
  fireEvent.pointerUp(canvas, { clientX: 22, clientY: 31, pointerId: 2 });
  expect(commit).not.toHaveBeenCalled();
  fireEvent.pointerDown(canvas, { clientX: 20, clientY: 30, pointerId: 3 });
  fireEvent.pointerMove(canvas, { clientX: 50, clientY: 100, pointerId: 3 });
  fireEvent.pointerUp(canvas, { clientX: 50, clientY: 100, pointerId: 3 });
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toMatchObject({ x: 0.5, y: 0.5 });
});

it("source-unavailable frame preview cannot start position dragging",()=>{
 const commit=vi.fn();const {container}=render(<VideoStage sourceUnavailable videoFile={null} videoRef={createRef<HTMLVideoElement>()} captions={[]} captionStyle={{lay:"over",fs:0.055,fc:"white",sc:"black",sw:0.18,bold:true,bar:0.22,pill:false}} captionPosition={DEFAULT_CAPTION_POSITION} onPositionCommit={commit}/>);
 const canvas=container.querySelector("canvas")!;expect(canvas.getAttribute("tabindex")).toBe("-1");expect(canvas.getAttribute("data-caption-drag")).toBe("disabled");
 fireEvent.pointerDown(canvas,{clientX:25,clientY:25,pointerId:1});fireEvent.pointerUp(canvas,{pointerId:1});expect(commit).not.toHaveBeenCalled();
});
