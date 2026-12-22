/**
 * Keyframe steps, exits and loops for caption instructions. Pure functions of the time, so the
 * preview and the export agree.
 */
import type { Ease, Key, Loop, RuleStyle } from "../captions/scene";

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const backOut = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
export const EASING: Readonly<Record<Ease, (t: number) => number>> = { smooth: easeOut, bounce: backOut, linear: (t) => t };

export type Pose = Readonly<{ x: number; y: number; size: number; rotation: number; opacity: number; color?: string }>;
type Field = "x" | "y" | "size" | "rotation" | "opacity" | "color";

/** Seconds after the words appear when a step happens. Steps timed from the end count back from it. */
export const keyTime = (key: Key, length: number) => Math.max(0, key.from === "end" ? length - key.at : key.at);

function mixColour(a: string, b: string, t: number): string {
  const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [x, y] = [parse(a), parse(b)];
  return `#${x.map((value, i) => Math.round(value + (y[i] - value) * t).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The pose `elapsed` seconds in. `base` is where the instruction puts the words; each step moves
 * them on from the previous value of the same field, with the step's own easing.
 */
export function poseAt(base: Pose, keys: readonly Key[] | undefined, elapsed: number, length: number): Pose {
  if (!keys || keys.length === 0) return base;
  const timed = keys.map((key) => ({ key, at: keyTime(key, length) })).sort((a, b) => a.at - b.at);
  const out: Record<string, unknown> = { ...base };
  for (const field of ["x", "y", "size", "rotation", "opacity", "color"] as Field[]) {
    let fromAt = 0;
    let fromValue = base[field];
    for (const { key, at } of timed) {
      const value = key[field];
      if (value === undefined) continue;
      if (elapsed >= at) { fromAt = at; fromValue = value; continue; }
      if (fromValue === undefined) { fromValue = value; break; }
      const t = EASING[key.ease ?? "smooth"](clamp01((elapsed - fromAt) / Math.max(0.001, at - fromAt)));
      out[field] = typeof value === "string" ? mixColour(fromValue as string, value, clamp01(t)) : (fromValue as number) + (value - (fromValue as number)) * t;
      fromValue = undefined;
      break;
    }
    if (fromValue !== undefined) out[field] = fromValue;
  }
  return out as Pose;
}

export type Wobble = Readonly<{ dx: number; dy: number; scale: number; rotation: number; alpha: number; glow: number }>;

/** A repeating movement. `em` is the text size in pixels. */
export function loopAt(loop: Loop | undefined, speed: number, elapsed: number, em: number): Wobble {
  const rest = { dx: 0, dy: 0, scale: 1, rotation: 0, alpha: 1, glow: 0 };
  const t = Math.max(0, elapsed) * speed;
  switch (loop) {
    case "pulse": return { ...rest, scale: 1 + 0.06 * Math.sin(t * Math.PI * 2) };
    case "float": return { ...rest, dy: Math.sin(t * Math.PI) * em * 0.12 };
    case "shake": return { ...rest, dx: Math.sin(t * 40) * em * 0.05 * (0.6 + 0.4 * Math.sin(t * 7)) };
    case "wiggle": return { ...rest, rotation: Math.sin(t * Math.PI * 2) * 0.07 };
    case "blink": return { ...rest, alpha: 0.55 + 0.45 * (Math.sin(t * Math.PI * 2) > -0.3 ? 1 : 0) };
    case "glow": return { ...rest, glow: 0.5 + 0.5 * Math.sin(t * Math.PI * 2) };
    default: return rest;
  }
}

/** How the exit reads as an entrance played backwards, counted from the end. */
export const exitAsEntrance = (style: RuleStyle): RuleStyle => ({ from: style.exit, duration: style.exitDuration ?? 0.35, ease: style.ease === "bounce" ? "smooth" : style.ease });
