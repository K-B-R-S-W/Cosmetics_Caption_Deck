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
  it.each(CAPTION_TRANSITION_EFFECTS)("keeps %s finite and bounded at fixed progress points", (effect) => {
    const samples = [0, 0.25, 0.5, 0.75, 1].map((fraction) =>
      at(effect, 1_000 + 600 * fraction));
    expect(samples.map((sample) => sample.progress)).toEqual(
      [...samples.map((sample) => sample.progress)].sort((left, right) => left - right),
    );
    for (const sample of samples) {
      expect(Number.isFinite(sample.opacity)).toBe(true);
      expect(sample.opacity).toBeGreaterThanOrEqual(0);
      expect(sample.opacity).toBeLessThanOrEqual(1);
      expect(sample.scale).toBeGreaterThanOrEqual(0.5);
      expect(sample.scale).toBeLessThanOrEqual(1.5);
      expect(Math.abs(sample.translation.xEm)).toBeLessThanOrEqual(1.1);
      expect(Math.abs(sample.translation.yEm)).toBeLessThanOrEqual(1.1);
      expect(Math.abs(sample.rotationRad)).toBeLessThanOrEqual(
        TRANSITION_CONSTANTS.swingInitialAngleRad,
      );
    }
  });

  it.each(CAPTION_TRANSITION_EFFECTS)("returns deterministic values for %s", (effect) => {
    expect(at(effect, 1_200)).toEqual(at(effect, 1_200));
    expect(at(effect, 2_000)).toMatchObject({
      opacity: 1,
      scale: 1,
      translation: { xEm: 0, yEm: 0 },
      rotationRad: 0,
      pivot: "center",
      progress: 1,
    });
  });

  it("uses a top-center pivot only for swing", () => {
    expect(at("swing", 1_000).pivot).toBe("top-center");
    expect(at("swing", 1_000).rotationRad).toBe(TRANSITION_CONSTANTS.swingInitialAngleRad);
    expect(at("zoom-in", 1_000).pivot).toBe("center");
  });

  it("limits flash to safe opacity and at most three pulses", () => {
    const samples = Array.from({ length: 121 }, (_, index) => at("flash", 1_000 + index * 5));
    expect(Math.min(...samples.map((sample) => sample.opacity)))
      .toBeGreaterThanOrEqual(TRANSITION_CONSTANTS.flashMinimumOpacity);
    let localPeaks = 0;
    for (let index = 1; index < samples.length - 1; index += 1) {
      if (samples[index].opacity > samples[index - 1].opacity &&
          samples[index].opacity > samples[index + 1].opacity) localPeaks += 1;
    }
    expect(localPeaks).toBeLessThanOrEqual(TRANSITION_CONSTANTS.flashPulseCount);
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
