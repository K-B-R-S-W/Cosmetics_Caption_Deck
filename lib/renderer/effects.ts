/**
 * The effects library: sparkles, confetti, fire and the rest, drawn in code from the time alone,
 * so a paused preview, playback and the exported video show the same thing for the same moment.
 */
import type { Effect } from "../captions/scene";

export type Area = Readonly<{ left: number; top: number; width: number; height: number }>;

/** Effects drawn behind the words; the rest are drawn over them. Shine changes the text fill instead. */
export const BACK_EFFECTS: ReadonlySet<Effect> = new Set(["fire", "rays"]);

const PALETTE = ["#ff4d8d", "#ffd23f", "#4dd0ff", "#7cff6b", "#ffffff"] as const;
const TAU = Math.PI * 2;

/** The same number between 0 and 1 for the same seed and index, every time. */
export function noise(seed: number, index: number): number {
  let h = (seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h;
}

const fract = (value: number) => value - Math.floor(value);

function star(ctx: CanvasRenderingContext2D, x: number, y: number, outer: number, inner: number, points: number, turn = 0) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = turn + (i * Math.PI) / points - Math.PI / 2;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    else ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
}

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + size * 0.35);
  ctx.bezierCurveTo(x - size, y - size * 0.3, x - size * 0.45, y - size, x, y - size * 0.45);
  ctx.bezierCurveTo(x + size * 0.45, y - size, x + size, y - size * 0.3, x, y + size * 0.35);
  ctx.fill();
}

/**
 * Draws one effect into `area`. `t` is seconds since the words appeared, `em` the text size in
 * pixels, `color` the chosen colour (each effect has its own when none is chosen).
 */
export function paintEffect(ctx: CanvasRenderingContext2D, effect: Effect, area: Area, t: number, em: number, seed: number, color?: string) {
  const { left, top, width, height } = area;
  const time = Math.max(0, t);
  ctx.save();
  switch (effect) {
    case "sparkles": {
      ctx.fillStyle = color ?? "#fff6c2";
      ctx.shadowColor = color ?? "#fff6c2";
      ctx.shadowBlur = em * 0.3;
      for (let i = 0; i < 16; i += 1) {
        const twinkle = Math.sin((time * (1.2 + noise(seed, i * 7) * 1.6) + noise(seed, i * 7 + 1)) * TAU);
        if (twinkle <= 0) continue;
        ctx.globalAlpha = twinkle;
        const r = em * (0.08 + noise(seed, i * 7 + 2) * 0.16) * (0.5 + twinkle * 0.5);
        star(ctx, left + noise(seed, i * 7 + 3) * width, top + noise(seed, i * 7 + 4) * height, r, r * 0.25, 4, time * 0.8);
      }
      break;
    }
    case "confetti": {
      const count = width > em * 20 ? 48 : 26;
      for (let i = 0; i < count; i += 1) {
        const speed = 0.35 + noise(seed, i * 5) * 0.4;
        const fall = fract(time * speed + noise(seed, i * 5 + 1));
        const x = left + noise(seed, i * 5 + 2) * width + Math.sin(time * 3 + i) * em * 0.25;
        const y = top - em + fall * (height + em * 2);
        ctx.globalAlpha = Math.min(1, (1 - fall) * 4);
        ctx.fillStyle = i % 3 === 0 && color ? color : PALETTE[i % PALETTE.length];
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(time * (2 + noise(seed, i * 5 + 3) * 4) + i);
        ctx.fillRect(-em * 0.09, -em * 0.045, em * 0.18, em * 0.09);
        ctx.restore();
      }
      break;
    }
    case "hearts":
    case "bubbles": {
      for (let i = 0; i < 12; i += 1) {
        const rise = fract(time * (0.25 + noise(seed, i * 3) * 0.25) + noise(seed, i * 3 + 1));
        const x = left + noise(seed, i * 3 + 2) * width + Math.sin(time * 2 + i) * em * 0.3;
        const y = top + height - rise * (height + em * 2);
        const size = em * (0.2 + noise(seed, i * 3 + 2) * 0.25);
        ctx.globalAlpha = Math.min(1, (1 - rise) * 2.5) * Math.min(1, rise * 6);
        if (effect === "hearts") {
          ctx.fillStyle = color ?? "#ff4d8d";
          heart(ctx, x, y, size);
        } else {
          ctx.strokeStyle = color ?? "#bfefff";
          ctx.lineWidth = Math.max(1, em * 0.04);
          ctx.beginPath();
          ctx.arc(x, y, size, 0, TAU);
          ctx.stroke();
          ctx.fillStyle = "rgba(255,255,255,0.6)";
          ctx.beginPath();
          ctx.arc(x - size * 0.35, y - size * 0.35, size * 0.2, 0, TAU);
          ctx.fill();
        }
      }
      break;
    }
    case "stars": {
      // A burst when the words arrive, gone after a second and a half.
      const p = Math.min(1, time / 0.9);
      if (time > 1.5) break;
      const cx = left + width / 2;
      const cy = top + height / 2;
      const reach = Math.max(width, height) * 0.55 + em;
      ctx.fillStyle = color ?? "#ffd23f";
      for (let i = 0; i < 14; i += 1) {
        const angle = (i / 14) * TAU + noise(seed, i) * 0.4;
        const dist = (1 - (1 - p) ** 3) * reach * (0.6 + noise(seed, i + 20) * 0.5);
        ctx.globalAlpha = Math.max(0, 1 - time / 1.5);
        star(ctx, cx + Math.cos(angle) * dist, cy + Math.sin(angle) * dist, em * 0.22, em * 0.09, 5, time * 3);
      }
      break;
    }
    case "fire": {
      // Soft tongues of flame rising from under the words, each a glowing teardrop that
      // flickers on its own, and a few embers. The soft edges keep the picture behind visible.
      const tongues = Math.max(3, Math.round(width / (em * 0.9)));
      const base = top + height * 0.92;
      for (let layer = 0; layer < 2; layer += 1) {
        for (let i = 0; i < tongues; i += 1) {
          const k = i * 2 + layer * 97;
          const x = left + ((i + 0.5 + (layer ? 0.5 : 0)) / tongues) * width + Math.sin(time * 3 + k) * em * 0.08;
          const lick = 0.7 + 0.3 * Math.sin(time * (7 + noise(seed, k) * 5) + noise(seed, k + 9) * TAU);
          const h = (height * (layer ? 1.35 : 2) + em * 0.5) * lick;
          const w = (width / tongues) * (layer ? 0.9 : 1.15);
          const cy = base - h * 0.42;
          const glow = ctx.createRadialGradient(x, base - h * 0.18, 0, x, cy, h * 0.62);
          glow.addColorStop(0, layer ? "rgba(255,250,210,0.95)" : "rgba(255,230,150,0.9)");
          glow.addColorStop(0.35, color ?? "rgba(255,140,30,0.85)");
          glow.addColorStop(0.75, "rgba(235,60,15,0.5)");
          glow.addColorStop(1, "rgba(160,20,10,0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          // A teardrop: round at the bottom, narrowing to a leaning tip.
          const tip = x + Math.sin(time * 5 + k) * w * 0.25;
          ctx.moveTo(x - w / 2, base);
          ctx.bezierCurveTo(x - w * 0.62, base - h * 0.45, tip - w * 0.12, base - h * 0.8, tip, base - h);
          ctx.bezierCurveTo(tip + w * 0.12, base - h * 0.8, x + w * 0.62, base - h * 0.45, x + w / 2, base);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.fillStyle = "rgba(255,200,90,0.9)";
      for (let i = 0; i < 10; i += 1) {
        const rise = fract(time * (0.6 + noise(seed, i + 50) * 0.6) + noise(seed, i + 60));
        ctx.globalAlpha = (1 - rise) * 0.9;
        ctx.beginPath();
        ctx.arc(left + noise(seed, i + 70) * width + Math.sin(time * 4 + i) * em * 0.1, base - rise * (height * 1.6 + em), Math.max(1, em * 0.035), 0, TAU);
        ctx.fill();
      }
      break;
    }
    case "rays": {
      ctx.globalCompositeOperation = "lighter";
      const cx = left + width / 2;
      const cy = top + height / 2;
      const radius = Math.max(width, height) * 1.1 + em * 2;
      const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      gradient.addColorStop(0, color ?? "rgba(255,236,170,0.55)");
      gradient.addColorStop(1, "rgba(255,236,170,0)");
      ctx.fillStyle = gradient;
      const spin = time * 0.4;
      for (let i = 0; i < 12; i += 1) {
        const a = spin + (i / 12) * TAU;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, a, a + TAU / 28);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "snow": {
      ctx.fillStyle = color ?? "#ffffff";
      for (let i = 0; i < 60; i += 1) {
        const fall = fract(time * (0.08 + noise(seed, i * 4) * 0.1) + noise(seed, i * 4 + 1));
        const x = left + fract(noise(seed, i * 4 + 2) + Math.sin(time * 0.8 + i) * 0.02) * width;
        const y = top + fall * height;
        ctx.globalAlpha = 0.5 + noise(seed, i * 4 + 3) * 0.5;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1, em * (0.03 + noise(seed, i * 4 + 3) * 0.05)), 0, TAU);
        ctx.fill();
      }
      break;
    }
    case "shine":
      break;
  }
  ctx.restore();
}

/** Where the shine band is across the text, 0 to 1, repeating every two seconds. */
export const shineAt = (t: number) => fract(Math.max(0, t) / 2) * 1.6 - 0.3;
