import { describe, expect, it } from "vitest";

import type { CaptionCue } from "@/lib/captions";
import { previewTimelineDrag } from "./timelineInteraction";

function cue(id: string, startMs: number, endMs: number): CaptionCue {
  return { id, startMs, endMs, text: id, words: [] };
}

const cues = [cue("a", 0, 1_000), cue("b", 1_200, 2_000)];

describe("timeline drag preview", () => {
  it("previews movement without mutating the source", () => {
    const preview = previewTimelineDrag({
      cues,
      cueId: "b",
      mode: "move",
      deltaMs: 500,
      durationMs: 4_000,
      zoom: 1,
      playheadMs: 3_500,
      snapThresholdPx: 0,
    });
    expect(preview?.cue).toMatchObject({ startMs: 1_700, endMs: 2_500 });
    expect(cues[1]).toMatchObject({ startMs: 1_200, endMs: 2_000 });
  });

  it("clamps movement at a neighbor and exposes the blocked boundary", () => {
    const preview = previewTimelineDrag({
      cues,
      cueId: "b",
      mode: "move",
      deltaMs: -500,
      durationMs: 4_000,
      zoom: 1,
      playheadMs: 4_000,
      snapThresholdPx: 0,
    });
    expect(preview?.cue).toMatchObject({ startMs: 1_000, endMs: 1_800 });
    expect(preview?.blocked).toBe(true);
  });

  it("clamps resize to the 300 ms minimum", () => {
    const preview = previewTimelineDrag({
      cues,
      cueId: "b",
      mode: "resize-start",
      deltaMs: 700,
      durationMs: 4_000,
      zoom: 1,
      playheadMs: 4_000,
      snapThresholdPx: 0,
    });
    expect(preview?.cue.startMs).toBe(1_700);
    expect(preview?.blocked).toBe(true);
  });

  it("snaps an edited edge within the zoom-derived threshold", () => {
    const preview = previewTimelineDrag({
      cues,
      cueId: "b",
      mode: "resize-end",
      deltaMs: 950,
      durationMs: 4_000,
      zoom: 1,
      playheadMs: 3_000,
    });
    expect(preview?.cue.endMs).toBe(3_000);
    expect(preview?.snapped).toBe(true);
  });

  it("snaps an edited edge to a waveform silence boundary", () => {
    const preview = previewTimelineDrag({
      cues,
      cueId: "b",
      mode: "resize-end",
      deltaMs: 480,
      durationMs: 4_000,
      zoom: 1,
      playheadMs: 4_000,
      silenceEdgesMs: [2_000, 2_500],
    });
    expect(preview?.cue.endMs).toBe(2_500);
    expect(preview?.snapped).toBe(true);
  });

  it("handles a dense 300-cue fixture without overlaps", () => {
    const dense = Array.from({ length: 300 }, (_, index) =>
      cue(`cue-${index}`, index * 800, index * 800 + 300)
    );
    const preview = previewTimelineDrag({
      cues: dense,
      cueId: "cue-150",
      mode: "move",
      deltaMs: 600,
      durationMs: 240_000,
      zoom: 2,
      playheadMs: 0,
      snapThresholdPx: 0,
    });
    expect(preview?.cue.endMs).toBeLessThanOrEqual(dense[151].startMs);
    expect(preview?.blocked).toBe(true);
  });
});
