/**
 * Exit and loop animations. Both are settings for the whole project, stored in the v18 document
 * containers `exitAnimation` and `loopAnimation`. They are pure functions of time, so the preview
 * and the exported video draw the same thing.
 */

export const EXIT_EFFECTS = ["none", "fade", "slide-down", "zoom-out", "blur-out", "drop"] as const;
export const LOOP_EFFECTS = ["none", "float", "pulse", "sway", "wobble"] as const;

export type ExitEffect = typeof EXIT_EFFECTS[number];
export type LoopEffect = typeof LOOP_EFFECTS[number];

export type ExitSettings = Readonly<{ effect: ExitEffect; durationMs: number }>;
export type LoopSettings = Readonly<{ effect: LoopEffect; speed: number; intensity: number }>;

export const EXIT_LABELS: Readonly<Record<ExitEffect, string>> = {
  none: "None", fade: "Fade", "slide-down": "Slide down", "zoom-out": "Shrink", "blur-out": "Blur", drop: "Drop",
};
export const LOOP_LABELS: Readonly<Record<LoopEffect, string>> = {
  none: "None", float: "Float", pulse: "Pulse", sway: "Sway", wobble: "Wobble",
};

export const MOTION_LIMITS = {
  exitMinMs: 100, exitMaxMs: 1_500, exitDefaultMs: 400,
  // Like the entrance, an exit never takes more than a third of the caption, so the middle stays readable.
  exitMaxCueFraction: 0.35,
  speedMin: 0.5, speedMax: 2,
  intensityMin: 0.25, intensityMax: 1,
  loopPeriodMs: 2_400,
} as const;

export const DEFAULT_EXIT: ExitSettings = { effect: "none", durationMs: MOTION_LIMITS.exitDefaultMs };
export const DEFAULT_LOOP: LoopSettings = { effect: "none", speed: 1, intensity: 0.6 };

function num(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** Stored values may be missing, old or damaged, so every field is checked and clamped. */
export function resolveExit(raw: Readonly<Record<string, unknown>> | undefined): ExitSettings {
  if (!raw) return DEFAULT_EXIT;
  const effect = EXIT_EFFECTS.find((candidate) => candidate === raw.effect) ?? "none";
  return { effect, durationMs: num(raw.durationMs, MOTION_LIMITS.exitMinMs, MOTION_LIMITS.exitMaxMs, MOTION_LIMITS.exitDefaultMs) };
}

export function resolveLoop(raw: Readonly<Record<string, unknown>> | undefined): LoopSettings {
  if (!raw) return DEFAULT_LOOP;
  const effect = LOOP_EFFECTS.find((candidate) => candidate === raw.effect) ?? "none";
  return {
    effect,
    speed: num(raw.speed, MOTION_LIMITS.speedMin, MOTION_LIMITS.speedMax, DEFAULT_LOOP.speed),
    intensity: num(raw.intensity, MOTION_LIMITS.intensityMin, MOTION_LIMITS.intensityMax, DEFAULT_LOOP.intensity),
  };
}

export const isDefaultExit = (settings: ExitSettings) => settings.effect === "none";
export const isDefaultLoop = (settings: LoopSettings) => settings.effect === "none";

export type CaptionMotion = Readonly<{
  opacity: number;
  scale: number;
  xEm: number;
  yEm: number;
  rotationRad: number;
  blurEm: number;
}>;

export const NO_MOTION: CaptionMotion = { opacity: 1, scale: 1, xEm: 0, yEm: 0, rotationRad: 0, blurEm: 0 };

export function effectiveExitDurationMs(cueDurationMs: number, settings: ExitSettings): number {
  if (settings.effect === "none") return 0;
  return Math.min(settings.durationMs, Math.max(0, cueDurationMs) * MOTION_LIMITS.exitMaxCueFraction);
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;

export function getCaptionMotion(input: Readonly<{
  cueStartMs: number;
  cueEndMs: number;
  currentTimeMs: number;
  exit: ExitSettings;
  loop: LoopSettings;
  reducedMotion?: boolean;
}>): CaptionMotion {
  if (input.reducedMotion) return NO_MOTION;
  let motion = NO_MOTION;

  if (input.loop.effect !== "none") {
    const elapsed = Math.max(0, input.currentTimeMs - input.cueStartMs);
    const phase = (elapsed / (MOTION_LIMITS.loopPeriodMs / input.loop.speed)) * Math.PI * 2;
    const i = input.loop.intensity;
    // Every loop starts at zero offset and stays small, so nothing jumps when a caption appears.
    switch (input.loop.effect) {
      case "float": motion = { ...motion, yEm: Math.sin(phase) * 0.12 * i }; break;
      case "pulse": motion = { ...motion, scale: 1 + Math.sin(phase) * 0.05 * i }; break;
      case "sway": motion = { ...motion, rotationRad: Math.sin(phase) * (3 * Math.PI / 180) * i }; break;
      case "wobble": motion = { ...motion, xEm: Math.sin(phase) * 0.05 * i, rotationRad: Math.sin(phase * 2) * (1.5 * Math.PI / 180) * i }; break;
    }
  }

  const cueDuration = input.cueEndMs - input.cueStartMs;
  const exitMs = effectiveExitDurationMs(cueDuration, input.exit);
  if (exitMs > 0) {
    const t = (input.currentTimeMs - (input.cueEndMs - exitMs)) / exitMs;
    if (t > 0) {
      const p = easeOut(Math.min(1, t));
      const fade = { opacity: motion.opacity * (1 - p) };
      switch (input.exit.effect) {
        case "fade": motion = { ...motion, ...fade }; break;
        case "slide-down": motion = { ...motion, ...fade, yEm: motion.yEm + 0.6 * p }; break;
        case "zoom-out": motion = { ...motion, ...fade, scale: motion.scale * (1 - 0.3 * p) }; break;
        case "blur-out": motion = { ...motion, ...fade, blurEm: 0.35 * p }; break;
        // The fall speeds up like something dropped, so it uses the straight progress, not the eased one.
        case "drop": motion = { ...motion, ...fade, yEm: motion.yEm + 1.1 * Math.min(1, t) ** 2 }; break;
      }
    }
  }
  return motion;
}
