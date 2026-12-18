// @vitest-environment jsdom
import {createElement} from "react";
import {cleanup,render,screen,fireEvent} from "@testing-library/react";
import {afterEach,vi} from "vitest";
import {Timeline} from "./Timeline";
afterEach(cleanup);
import { describe, expect, it } from "vitest";

import type { CaptionCue } from "@/lib/captions";
import {
  isAutoScrollAllowed,
  calculatePointerAnchoredZoom,
  captionEditingZoom,
  layoutTimelineCues,
  TIMELINE_MAX_ZOOM,
  TIMELINE_MIN_ZOOM,
  timelinePixelsPerSecond,
  timelineTickIntervalSeconds,
  timelineTicks,
} from "./Timeline";

function cue(id: string, startMs: number, endMs: number): CaptionCue {
  return { id, startMs, endMs, text: id, words: [] };
}

describe("timeline layout", () => {
  it("fully zooms editable short words beyond the former 8x cap", () => {
    const short = { ...cue("short", 0, 300), words: [{
      id: "word", text: "short", startMs: 0, endMs: 40, timingSource: "manual" as const,
    }] };
    const result = captionEditingZoom(short, 1);
    expect(TIMELINE_MAX_ZOOM).toBe(24);
    expect(result).toEqual({ zoom: 22.917, limited: false });
    expect(40 * timelinePixelsPerSecond(result.zoom) / 1_000).toBeGreaterThanOrEqual(44);
    expect(captionEditingZoom({ ...short, words: [{ ...short.words[0], endMs: 30 }] }, 1))
      .toEqual({ zoom: 24, limited: true });
  });
  it("positions cue blocks directly from millisecond timing", () => {
    expect(layoutTimelineCues([
      cue("a", 1_000, 2_500),
      cue("b", 3_000, 3_300),
    ], 2)).toEqual([
      { id: "a", leftPx: 96, widthPx: 144 },
      { id: "b", leftPx: 288, widthPx: 28.8 },
    ]);
  });

  it("keeps dense non-overlapping cues at their true positions", () => {
    const cues = Array.from({ length: 300 }, (_, index) =>
      cue(`cue-${index}`, index * 800, index * 800 + 300)
    );
    const started = performance.now();
    const layout = layoutTimelineCues(cues, 4);

    expect(layout).toHaveLength(300);
    for (let index = 1; index < layout.length; index += 1) {
      expect(layout[index].leftPx).toBeGreaterThanOrEqual(
        layout[index - 1].leftPx + layout[index - 1].widthPx,
      );
    }
    expect(performance.now() - started).toBeLessThan(100);
  });

  it("adapts ruler intervals and covers the full duration", () => {
    expect(timelineTickIntervalSeconds(0.5)).toBe(5);
    expect(timelineTickIntervalSeconds(4)).toBe(1);
    expect(timelineTicks(7_500, 1)).toEqual([0, 2_000, 4_000, 6_000, 7_500]);
    // An end time a hair past the last tick would print two labels on top of each other.
    expect(timelineTicks(60_400, 1).at(-1)).toBe(60_000);
    expect(timelineTicks(60_400, 1).filter((tick) => tick >= 60_000)).toEqual([60_000]);
  });

  it("yields auto-scroll until the manual-scroll idle expires", () => {
    expect(isAutoScrollAllowed(2_000, 1_000)).toBe(false);
    expect(isAutoScrollAllowed(2_500, 1_000)).toBe(true);
  });

  it("keeps the time under the pointer anchored while wheel zooming", () => {
    const result = calculatePointerAnchoredZoom({
      zoom: 1,
      deltaY: -100,
      pointerX: 200,
      scrollLeft: 400,
      viewportWidth: 600,
      durationMs: 60_000,
    });
    expect(result.zoom).toBeCloseTo(1.1);
    expect((result.scrollLeft + 200) / timelinePixelsPerSecond(result.zoom))
      .toBeCloseTo((400 + 200) / timelinePixelsPerSecond(1));
  });

  it("clamps wheel zoom and resulting scroll bounds", () => {
    expect(calculatePointerAnchoredZoom({
      zoom: TIMELINE_MAX_ZOOM,
      deltaY: -10_000,
      pointerX: 500,
      scrollLeft: 99_999,
      viewportWidth: 500,
      durationMs: 1_000,
    })).toEqual({ zoom: 24, scrollLeft: 652 });
    expect(calculatePointerAnchoredZoom({
      zoom: TIMELINE_MIN_ZOOM,
      deltaY: 10_000,
      pointerX: 0,
      scrollLeft: 0,
      viewportWidth: 500,
      durationMs: 60_000,
    }).zoom).toBe(TIMELINE_MIN_ZOOM);
  });

  it("keeps four-minute zoom-24 frame calculations within the 13.3 ms work budget", () => {
    const cues = Array.from({ length: 300 }, (_, index) => cue(`cue-${index}`, index * 800, index * 800 + 300));
    const measure = (operation: () => void) => {
      for (let index = 0; index < 20; index++) operation();
      const samples = Array.from({ length: 120 }, () => {
        const started = performance.now(); operation(); return performance.now() - started;
      }).sort((a, b) => a - b);
      return samples[Math.ceil(samples.length * 0.95) - 1];
    };
    const width = 240 * timelinePixelsPerSecond(24);
    expect(width).toBe(276_480);
    expect(timelineTicks(240_000, 24)).toHaveLength(241);
    expect(timelineTicks(240_000, 24)).toHaveLength(timelineTicks(240_000, 8).length);
    let playhead = 0;
    const p95Ms = {
      cueLayout: measure(() => { layoutTimelineCues(cues, 24); }),
      rulerTicks: measure(() => { timelineTicks(240_000, 24); }),
      playheadPosition: measure(() => { playhead = Math.max(0, Math.min(240_000, 120_000)) * timelinePixelsPerSecond(24) / 1_000; }),
      scrollAnchoring: measure(() => { calculatePointerAnchoredZoom({ zoom: 23, deltaY: -100, pointerX: 400, scrollLeft: 120_000, viewportWidth: 800, durationMs: 240_000 }); }),
    };
    expect(playhead).toBe(138_240);
    for (const value of Object.values(p95Ms)) expect(value).toBeLessThan(13.3);
    console.info("TIMELINE_ZOOM24_WORK", { cues: 300, ticks: 241, contentWidth: width, iterations: 120, p95Ms });
  });
});

it("logical timeline editing remains enabled while all media seeking is gated",()=>{
 const onSeek=vi.fn(),onAdd=vi.fn();const props={cues:[cue("c",0,4000)],durationMs:4000,mediaAvailable:false,currentTimeMs:0,zoom:1,selectedCueId:null,onSeek,onAdd,onSelectCue:vi.fn(),onZoomChange:vi.fn(),onDelete:vi.fn(),onMoveCue:vi.fn(),onResizeCue:vi.fn(),onNudgeCue:vi.fn(),onSetCueTiming:()=>null,onResetCueTiming:()=>null,onSplitCue:vi.fn(),onMergeCue:vi.fn(),onDuplicateCue:vi.fn()};
 const {rerender}=render(createElement(Timeline,props));const ruler=screen.getByRole("slider",{name:"Timeline seek"});
 expect(ruler.getAttribute("aria-disabled")).toBe("true");fireEvent.keyDown(ruler,{key:"ArrowRight"});fireEvent.pointerDown(ruler,{clientX:100,pointerId:1});expect(onSeek).not.toHaveBeenCalled();
 const add=screen.getByRole("button",{name:/^Add$/});expect(add.hasAttribute("disabled")).toBe(false);fireEvent.click(add);expect(onAdd).toHaveBeenCalledOnce();
 expect(screen.getByRole("button",{name:/Playhead at/}).hasAttribute("disabled")).toBe(true);
 rerender(createElement(Timeline,{...props,mediaAvailable:true}));fireEvent.keyDown(screen.getByRole("slider",{name:"Timeline seek"}),{key:"ArrowRight"});expect(onSeek).toHaveBeenCalledWith(100);
});
