import { describe, expect, it } from "vitest";

import {
  CAPTION_TRANSITION_EFFECTS,
  DEFAULT_CAPTION_TRANSITION,
  TRANSITION_CONSTANTS,
  getCaptionTransitionProgress,
} from "./transitions";

function at(
  effect: typeof CAPTION_TRANSITION_EFFECTS[number],
  currentTimeMs: number,
  speed = 1,
  cueDurationMs = 2_000,
) {
  return getCaptionTransitionProgress({
    cueStartMs: 1_000,
    currentTimeMs,
    cueDurationMs,
    transition: {
      ...DEFAULT_CAPTION_TRANSITION,
      effect,
      speed,
    },
  });
}

describe("caption transition progress", () => {
  it.each(CAPTION_TRANSITION_EFFECTS)("returns deterministic values for %s", (effect) => {
    expect(at(effect, 1_200)).toEqual(at(effect, 1_200));
    expect(at(effect, 2_000)).toMatchObject({
      opacity: 1,
      scale: 1,
      translation: { xEm: 0, yEm: 0 },
      progress: 1,
    });
  });

  it("maps each entrance to only opacity, scale, or vertical translation", () => {
    expect(at("fade", 1_000)).toMatchObject({ opacity: 0, scale: 1 });
    expect(at("pop", 1_000)).toMatchObject({
      opacity: 0,
      scale: TRANSITION_CONSTANTS.popInitialScale,
    });
    expect(at("soft-rise", 1_000).translation.yEm)
      .toBe(TRANSITION_CONSTANTS.softRiseOffsetEm);
    expect(at("slide-up", 1_000).translation.yEm)
      .toBe(TRANSITION_CONSTANTS.slideUpOffsetEm);
    expect(at("none", 1_000)).toMatchObject({ opacity: 1, scale: 1, progress: 1 });
  });

  it("applies speed before the cue-duration legibility cap", () => {
    expect(at("fade", 1_300, 2).progress).toBe(1);
    expect(at("fade", 1_300, 0.5).progress).toBeLessThan(1);
  });

  it("limits a 300 ms cue entrance to 150 ms", () => {
    const start = at("slide-up", 1_000, 0.5, 300);
    const complete = at("slide-up", 1_150, 0.5, 300);
    expect(start.effectiveDurationMs).toBe(150);
    expect(complete).toMatchObject({ opacity: 1, progress: 1 });
  });

  it("lets reduced motion bypass only the visual entrance", () => {
    expect(getCaptionTransitionProgress({
      cueStartMs: 1_000,
      currentTimeMs: 1_000,
      cueDurationMs: 2_000,
      transition: { ...DEFAULT_CAPTION_TRANSITION, effect: "pop" },
      reducedMotion: true,
    })).toMatchObject({ opacity: 1, scale: 1, progress: 1 });
  });
});
