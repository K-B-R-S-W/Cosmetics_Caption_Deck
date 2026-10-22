export const CAPTION_TRANSITION_EFFECTS = [
  "none",
  "soft-rise",
  "fade",
  "pop",
  "slide-up",
] as const;

export type CaptionTransitionEffect = typeof CAPTION_TRANSITION_EFFECTS[number];

export type CaptionTransition = Readonly<{
  effect: CaptionTransitionEffect;
  entranceDurationMs: number;
  speed: number;
}>;

export const TRANSITION_CONSTANTS = {
  minimumSpeed: 0.5,
  maximumSpeed: 2,
  defaultEntranceDurationMs: 600,
  minimumEntranceDurationMs: 100,
  maximumEntranceDurationMs: 2_000,
  // At least the latter half of every cue is fully static and legible. A
  // minimum 300 ms cue therefore completes its entrance within 150 ms.
  maximumCueDurationFraction: 0.5,
  softRiseOffsetEm: 0.35,
  slideUpOffsetEm: 0.8,
  popInitialScale: 0.84,
} as const;

export const DEFAULT_CAPTION_TRANSITION: CaptionTransition = {
  effect: "none",
  entranceDurationMs: TRANSITION_CONSTANTS.defaultEntranceDurationMs,
  speed: 1,
};

export type CaptionTransitionProgress = Readonly<{
  opacity: number;
  scale: number;
  translation: Readonly<{ xEm: number; yEm: number }>;
  progress: number;
  effectiveDurationMs: number;
}>;

export const TRANSITION_EASING = {
  easeOutCubic(value: number): number {
    const inverse = 1 - value;
    return 1 - inverse * inverse * inverse;
  },
} as const;

export function isCaptionTransition(value: CaptionTransition): boolean {
  return CAPTION_TRANSITION_EFFECTS.includes(value.effect) &&
    Number.isFinite(value.entranceDurationMs) &&
    value.entranceDurationMs >= TRANSITION_CONSTANTS.minimumEntranceDurationMs &&
    value.entranceDurationMs <= TRANSITION_CONSTANTS.maximumEntranceDurationMs &&
    Number.isFinite(value.speed) &&
    value.speed >= TRANSITION_CONSTANTS.minimumSpeed &&
    value.speed <= TRANSITION_CONSTANTS.maximumSpeed;
}

export function getCaptionTransitionProgress(input: Readonly<{
  cueStartMs: number;
  currentTimeMs: number;
  cueDurationMs: number;
  transition: CaptionTransition;
  reducedMotion?: boolean;
}>): CaptionTransitionProgress {
  if (input.transition.effect === "none" || input.reducedMotion) {
    return completeProgress(0);
  }
  const requestedDurationMs = input.transition.entranceDurationMs /
    input.transition.speed;
  const effectiveDurationMs = Math.min(
    requestedDurationMs,
    Math.max(0, input.cueDurationMs) *
      TRANSITION_CONSTANTS.maximumCueDurationFraction,
  );
  if (effectiveDurationMs <= 0) return completeProgress(0);
  const linear = clamp(
    (input.currentTimeMs - input.cueStartMs) / effectiveDurationMs,
    0,
    1,
  );
  const eased = TRANSITION_EASING.easeOutCubic(linear);
  const remaining = 1 - eased;
  switch (input.transition.effect) {
    case "fade":
      return progress(eased, 1, 0, eased, effectiveDurationMs);
    case "pop":
      return progress(
        eased,
        TRANSITION_CONSTANTS.popInitialScale +
          (1 - TRANSITION_CONSTANTS.popInitialScale) * eased,
        0,
        eased,
        effectiveDurationMs,
      );
    case "soft-rise":
      return progress(
        eased,
        1,
        TRANSITION_CONSTANTS.softRiseOffsetEm * remaining,
        eased,
        effectiveDurationMs,
      );
    case "slide-up":
      return progress(
        eased,
        1,
        TRANSITION_CONSTANTS.slideUpOffsetEm * remaining,
        eased,
        effectiveDurationMs,
      );
  }
}

function progress(
  opacity: number,
  scale: number,
  yEm: number,
  value: number,
  effectiveDurationMs: number,
): CaptionTransitionProgress {
  return {
    opacity,
    scale,
    translation: { xEm: 0, yEm },
    progress: value,
    effectiveDurationMs,
  };
}

function completeProgress(effectiveDurationMs: number): CaptionTransitionProgress {
  return progress(1, 1, 0, 1, effectiveDurationMs);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
