export const CAPTION_TRANSITION_EFFECTS = [
  "none",
  "soft-rise",
  "fade",
  "pop",
  "slide-up",
  "slide-down",
  "glide-left",
  "glide-right",
  "soft-zoom",
  "zoom-in",
  "zoom-out",
  "spring-pop",
  "float-in",
  "bounce",
  "drop-and-settle",
  "flash",
  "swing",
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
  slideDownOffsetEm: -0.8,
  glideOffsetEm: 1.1,
  floatOffsetXEm: -0.28,
  floatOffsetYEm: 0.3,
  dropOffsetEm: -1.1,
  dropOvershootEm: 0.16,
  bounceOffsetEm: 0.72,
  bounceOvershootEm: 0.18,
  popInitialScale: 0.84,
  softZoomInitialScale: 0.94,
  zoomInInitialScale: 0.72,
  zoomOutInitialScale: 1.28,
  springInitialScale: 0.7,
  springOvershootScale: 0.14,
  swingInitialAngleRad: Math.PI / 36,
  // Flash is intentionally limited to three gentle pulses and never goes
  // below 0.35 opacity to reduce photosensitivity risk.
  flashPulseCount: 3,
  flashMinimumOpacity: 0.35,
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
  rotationRad: number;
  pivot: "center" | "top-center";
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
  const effectiveDurationMs = getEffectiveTransitionDurationMs(
    input.cueDurationMs,
    input.transition,
  );
  if (effectiveDurationMs <= 0) return completeProgress(0);
  const linear = clamp(
    (input.currentTimeMs - input.cueStartMs) / effectiveDurationMs,
    0,
    1,
  );
  if (linear >= 1) return completeProgress(effectiveDurationMs);
  const eased = TRANSITION_EASING.easeOutCubic(linear);
  const remaining = 1 - eased;
  switch (input.transition.effect) {
    case "fade":
      return progress({ opacity: eased, value: eased, effectiveDurationMs });
    case "pop":
      return progress({
        opacity: eased,
        scale: TRANSITION_CONSTANTS.popInitialScale +
          (1 - TRANSITION_CONSTANTS.popInitialScale) * eased,
        value: eased,
        effectiveDurationMs,
      });
    case "soft-rise":
      return progress({ opacity: eased, yEm: TRANSITION_CONSTANTS.softRiseOffsetEm * remaining, value: eased, effectiveDurationMs });
    case "slide-up":
      return progress({ opacity: eased, yEm: TRANSITION_CONSTANTS.slideUpOffsetEm * remaining, value: eased, effectiveDurationMs });
    case "slide-down":
      return progress({ opacity: eased, yEm: TRANSITION_CONSTANTS.slideDownOffsetEm * remaining, value: eased, effectiveDurationMs });
    case "glide-left":
      return progress({ opacity: eased, xEm: -TRANSITION_CONSTANTS.glideOffsetEm * remaining, value: eased, effectiveDurationMs });
    case "glide-right":
      return progress({ opacity: eased, xEm: TRANSITION_CONSTANTS.glideOffsetEm * remaining, value: eased, effectiveDurationMs });
    case "soft-zoom":
      return progress({ opacity: eased, scale: interpolate(TRANSITION_CONSTANTS.softZoomInitialScale, 1, eased), value: eased, effectiveDurationMs });
    case "zoom-in":
      return progress({ opacity: eased, scale: interpolate(TRANSITION_CONSTANTS.zoomInInitialScale, 1, eased), value: eased, effectiveDurationMs });
    case "zoom-out":
      return progress({ opacity: eased, scale: interpolate(TRANSITION_CONSTANTS.zoomOutInitialScale, 1, eased), value: eased, effectiveDurationMs });
    case "spring-pop": {
      const overshoot = Math.sin(Math.PI * linear) * (1 - linear) *
        TRANSITION_CONSTANTS.springOvershootScale;
      return progress({
        opacity: eased,
        scale: interpolate(TRANSITION_CONSTANTS.springInitialScale, 1, eased) + overshoot,
        value: eased,
        effectiveDurationMs,
      });
    }
    case "float-in":
      return progress({
        opacity: eased,
        xEm: TRANSITION_CONSTANTS.floatOffsetXEm * remaining,
        yEm: TRANSITION_CONSTANTS.floatOffsetYEm * remaining,
        value: eased,
        effectiveDurationMs,
      });
    case "bounce": {
      const bounce = Math.abs(Math.sin(linear * Math.PI * 2)) * (1 - linear) *
        TRANSITION_CONSTANTS.bounceOvershootEm;
      return progress({
        opacity: eased,
        yEm: TRANSITION_CONSTANTS.bounceOffsetEm * remaining - bounce,
        value: eased,
        effectiveDurationMs,
      });
    }
    case "drop-and-settle": {
      const settle = Math.sin(linear * Math.PI * 2.5) * (1 - linear) *
        TRANSITION_CONSTANTS.dropOvershootEm;
      return progress({
        opacity: eased,
        yEm: TRANSITION_CONSTANTS.dropOffsetEm * remaining + settle,
        value: eased,
        effectiveDurationMs,
      });
    }
    case "flash": {
      const pulse = Math.sin(linear * Math.PI * TRANSITION_CONSTANTS.flashPulseCount) ** 2;
      const baseline = interpolate(TRANSITION_CONSTANTS.flashMinimumOpacity, 1, eased);
      return progress({
        opacity: clamp(baseline + pulse * (1 - linear) * 0.3, TRANSITION_CONSTANTS.flashMinimumOpacity, 1),
        value: eased,
        effectiveDurationMs,
      });
    }
    case "swing":
      return progress({
        opacity: eased,
        rotationRad: TRANSITION_CONSTANTS.swingInitialAngleRad *
          Math.cos(linear * Math.PI * 2.5) * remaining,
        pivot: "top-center",
        value: eased,
        effectiveDurationMs,
      });
  }
}

export function getEffectiveTransitionDurationMs(
  cueDurationMs: number,
  transition: CaptionTransition,
): number {
  if (transition.effect === "none") return 0;
  return Math.min(
    transition.entranceDurationMs / transition.speed,
    Math.max(0, cueDurationMs) * TRANSITION_CONSTANTS.maximumCueDurationFraction,
  );
}

function progress(input: Readonly<{
  opacity?: number;
  scale?: number;
  xEm?: number;
  yEm?: number;
  rotationRad?: number;
  pivot?: "center" | "top-center";
  value: number;
  effectiveDurationMs: number;
}>): CaptionTransitionProgress {
  return {
    opacity: input.opacity ?? 1,
    scale: input.scale ?? 1,
    translation: { xEm: input.xEm ?? 0, yEm: input.yEm ?? 0 },
    rotationRad: input.rotationRad ?? 0,
    pivot: input.pivot ?? "center",
    progress: input.value,
    effectiveDurationMs: input.effectiveDurationMs,
  };
}

function completeProgress(effectiveDurationMs: number): CaptionTransitionProgress {
  return progress({ value: 1, effectiveDurationMs });
}

function interpolate(start: number, end: number, value: number): number {
  return start + (end - start) * value;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
