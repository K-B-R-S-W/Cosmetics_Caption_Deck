/**
 * Draws captions in a design layout and look, and the frame extras (title behind the person, badges,
 * progress bar). Pure functions of the time, so the preview and the exported video match.
 */
import { BRAND, fallbackKeyWord, type Badge, type BehindTitle, type DesignSettings, type Look, type Motion } from "../captions/design";
import type { CaptionMotion } from "../captions/motion";
import { drawRun, prepareCaptionLayout, resolved, type PreparedCaptionLayout, type RenderCaption, type RenderStyle } from "./canvasRenderer";
import type { PixelRect } from "./placement";

type Resolved = ReturnType<typeof resolved>;
type Line = PreparedCaptionLayout["lines"][number];
type Role = "big" | "small" | "body";
type Block = Readonly<{ text: string; scale: number; role: Role; first: number }>;
type Laid = Readonly<{ block: Block; layout: PreparedCaptionLayout; style: Resolved; height: number; width: number }>;

const tokens = (text: string) => text.trim().split(/\s+/u).filter(Boolean);
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const backOut = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

/** The word being said now, from word timings when there are any, else spread evenly. */
export function spokenWordIndex(caption: Pick<RenderCaption, "t" | "s" | "e" | "words">, time: number): number {
  const count = tokens(caption.t).length;
  if (count === 0) return 0;
  if (caption.words && caption.words.length === count) {
    let index = 0;
    caption.words.forEach((word, i) => { if (time >= word.start) index = i; });
    return index;
  }
  const span = Math.max(0.001, caption.e - caption.s);
  return Math.min(count - 1, Math.max(0, Math.floor(((time - caption.s) / span) * count)));
}

export function blocksFor(design: DesignSettings, caption: RenderCaption, time: number): Block[] {
  const words = tokens(caption.t);
  if (words.length === 0) return [];
  const key = Math.min(words.length - 1, Math.max(0, caption.keyWord ?? fallbackKeyWord(caption.t)));
  const block = (from: number, to: number, scale: number, role: Role): Block[] =>
    to > from ? [{ text: words.slice(from, to).join(" "), scale, role, first: from }] : [];
  switch (design.layout) {
    case "two-level":
      return [...block(0, key, 1.15, "small"), ...block(key, key + 1, 2.8, "big"), ...block(key + 1, words.length, 1.15, "small")];
    case "one-word": {
      const now = spokenWordIndex(caption, time);
      return block(now, now + 1, now === key ? 3 : 2.4, "big");
    }
    case "stacked-left": {
      const out: Block[] = [];
      for (let from = 0; from < words.length;) {
        if (from === key) { out.push(...block(from, from + 1, 2.2, "big")); from += 1; continue; }
        const to = Math.min(from + 2, from < key ? key : words.length);
        out.push(...block(from, to, 1.2, "body"));
        from = to;
      }
      return out;
    }
    case "lower-bar":
      return block(0, words.length, 1, "body");
    default:
      return block(0, words.length, 1, "body");
  }
}

function layOut(ctx: CanvasRenderingContext2D, block: Block, canvasW: number, input: RenderStyle): Laid {
  const base = input.fontSize ?? input.fs;
  const maxWidth = canvasW * 0.9;
  let scale = block.scale;
  let styled: RenderStyle = { ...input, fontSize: base * scale, maxLineWidth: 0.9 };
  let layout = prepareCaptionLayout(ctx, block.text, canvasW, styled);
  const widest = Math.max(0, ...layout.lines.map((line) => line.width));
  // A single huge word cannot wrap, so it is shrunk to fit instead.
  if (widest > maxWidth) {
    scale *= maxWidth / widest;
    styled = { ...styled, fontSize: base * scale };
    layout = prepareCaptionLayout(ctx, block.text, canvasW, styled);
  }
  const style = resolved(styled);
  return {
    block, layout, style,
    height: layout.lines.reduce((sum, line) => sum + line.fontSizePx * 1.18, 0),
    width: Math.max(0, ...layout.lines.map((line) => line.width)),
  };
}

type Paint = Readonly<{ ctx: CanvasRenderingContext2D; line: Line; x: number; y: number; style: Resolved; letters: number; highlight: number | null; firstWord: number }>;

/** Draws every run of a line. `pick` chooses the fill for a word; `letters` limits how many are shown. */
function runs(paint: Paint, pick: (wordIndex: number) => string | CanvasGradient, stroke: boolean, dx = 0, dy = 0) {
  const { ctx, line, style, letters, firstWord } = paint;
  let x = paint.x + dx;
  let left = letters;
  for (const word of line.words) {
    x += word.leadingSpaceWidth;
    for (const run of word.runs) {
      const shown = Math.max(0, Math.min(run.clusters.length, left));
      left -= run.clusters.length;
      if (shown > 0) {
        ctx.fillStyle = pick(firstWord + word.tokenIndex);
        drawRun(ctx, run, x, paint.y + dy, style, stroke, shown, false);
      }
      x += run.width;
    }
  }
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, radius);
  else ctx.rect(x, y, w, h);
  ctx.fill();
}

function verticalGradient(ctx: CanvasRenderingContext2D, y: number, size: number, top: string, bottom: string): CanvasGradient {
  const gradient = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  gradient.addColorStop(0, top);
  gradient.addColorStop(1, bottom);
  return gradient;
}

/** One line of text in one look. `role` lets the small lines of a layout stay calm beside the big word. */
export function paintLine(paint: Paint, look: Look, role: Role) {
  const { ctx, line, x, y, style, highlight } = paint;
  const size = line.fontSizePx;
  const quiet = role === "small";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  const outlined = (width: number, color: string): Resolved => {
    ctx.strokeStyle = color;
    return { ...style, outlineWidthEm: width };
  };
  const lit = (color: string | CanvasGradient, lift: string) => (index: number) => (index === highlight ? lift : color);
  const soft = () => { ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = size * 0.22; ctx.shadowOffsetY = size * 0.06; };

  if (look === "marker") {
    const pad = size * 0.18;
    box(ctx, x - pad, y - size * 0.6, line.width + pad * 2, size * 1.18, size * 0.1, quiet ? "#141414" : "#ffd23f");
    runs({ ...paint, style: outlined(0, "transparent") }, lit(quiet ? "#ffffff" : "#141414", quiet ? "#ffd23f" : "#c2185b"), false);
    return;
  }
  if (look === "brand" && role === "big") {
    const pad = size * 0.2;
    box(ctx, x - pad, y - size * 0.62, line.width + pad * 2, size * 1.22, size * 0.22, BRAND.copper);
    runs({ ...paint, style: outlined(0, "transparent") }, () => "#ffffff", false);
    return;
  }
  if (look === "gold-3d" && !quiet) {
    const depth = Math.max(2, Math.round(size * 0.07));
    const edge = outlined(0.1, "#3a1c08");
    soft();
    runs({ ...paint, style: edge }, () => "#3a1c08", true, depth * 0.6, depth);
    ctx.shadowColor = "transparent";
    for (let d = depth - 1; d > 0; d -= 1) runs({ ...paint, style: edge }, () => "#7a3f10", false, d * 0.6, d);
    runs({ ...paint, style: outlined(0.05, "#5a2a10") }, lit(verticalGradient(ctx, y, size, "#fff3a8", "#ff9a1f"), "#ffffff"), true);
    return;
  }
  if (look === "neon" && !quiet) {
    ctx.shadowColor = "#ff3df0";
    ctx.shadowBlur = size * 0.45;
    runs({ ...paint, style: outlined(0.06, "#ff3df0") }, () => "#ffffff", true);
    ctx.shadowBlur = size * 0.2;
    runs({ ...paint, style: outlined(0, "transparent") }, lit("#ffffff", "#7dfcff"), false);
    return;
  }
  if (look === "gradient" && !quiet) {
    const gradient = ctx.createLinearGradient(x, 0, x + line.width, 0);
    gradient.addColorStop(0, "#ff4d8d");
    gradient.addColorStop(1, "#ffb03a");
    soft();
    runs({ ...paint, style: outlined(0.16, "#ffffff") }, () => "#ffffff", true);
    ctx.shadowColor = "transparent";
    runs({ ...paint, style: outlined(0, "transparent") }, lit(gradient, "#7b2ff7"), false);
    return;
  }
  if (look === "none") {
    soft();
    runs({ ...paint, style: outlined(style.outlineWidthEm, style.outlineColor) }, lit(style.fillColor, "#ffd23f"), style.outlineWidthEm > 0);
    return;
  }
  // Clean white, and the quiet lines of the other looks.
  soft();
  const accent = look === "brand" ? BRAND.light : look === "neon" ? "#7dfcff" : "#ffd23f";
  runs({ ...paint, style: outlined(look === "clean" ? 0.04 : 0.12, "#111111") }, lit("#ffffff", accent), true);
}

export type MotionState = Readonly<{ scale: number; dy: number; alpha: number; letters: number }>;

/** Where a design motion is `elapsed` seconds after its words appeared. `dy` is a share of the canvas height. */
export function motionAt(motion: Motion, elapsed: number, duration: number, letterCount: number, reducedMotion = false): MotionState {
  const rest = { scale: 1, dy: 0, alpha: 1, letters: Number.MAX_SAFE_INTEGER };
  if (reducedMotion) return rest;
  // Never fully invisible: a preview paused on the first frame of a caption must still show it.
  const fade = (p: number) => 0.45 + 0.55 * p;
  if (motion === "pop") {
    const p = clamp01(elapsed / 0.24);
    return { ...rest, scale: 0.6 + 0.4 * backOut(p), alpha: fade(clamp01(elapsed / 0.1)) };
  }
  if (motion === "slide-up") {
    const p = easeOut(clamp01(elapsed / 0.28));
    return { ...rest, dy: 0.04 * (1 - p), alpha: fade(p) };
  }
  if (motion === "punch") {
    const p = easeOut(clamp01(elapsed / 0.2));
    return { ...rest, scale: 1.5 - 0.5 * p, alpha: fade(clamp01(elapsed / 0.08)) };
  }
  if (motion === "typewriter") {
    const total = Math.min(0.9, duration * 0.6);
    return { ...rest, letters: total > 0 ? Math.max(1, Math.ceil(clamp01(elapsed / total) * letterCount)) : letterCount };
  }
  return rest;
}

export type DesignCaptionInput = Readonly<{
  ctx: CanvasRenderingContext2D;
  canvasW: number;
  canvasH: number;
  time: number;
  caption: RenderCaption;
  style: RenderStyle;
  design: DesignSettings;
  /** Exit and loop animation for this moment. */
  motion?: CaptionMotion;
  reducedMotion?: boolean;
  /** A paused preview shows entrances finished, so what is being edited is fully visible. */
  settled?: boolean;
}>;

export type DesignPlacement = Readonly<{ centerX: number; centerY: number; bounds: PixelRect }>;

export function paintDesignCaption(input: DesignCaptionInput): DesignPlacement | null {
  const { ctx, canvasW, canvasH, time, caption, style, design } = input;
  const laid = blocksFor(design, caption, time).map((block) => layOut(ctx, block, canvasW, style));
  if (laid.length === 0) return null;
  const height = laid.reduce((sum, item) => sum + item.height, 0);
  const width = Math.max(...laid.map((item) => item.width));
  const wantedY = design.layout === "lower-bar" ? 0.82 : style.placement?.y ?? style.yPosition ?? 0.72;
  const wantedX = style.placement?.x ?? 0.5;
  const centerY = Math.min(canvasH * 0.96 - height / 2, Math.max(canvasH * 0.04 + height / 2, wantedY * canvasH));
  const centerX = design.layout === "stacked-left" ? canvasW * 0.07 + width / 2 : wantedX * canvasW;
  const bounds = { left: centerX - width / 2, top: centerY - height / 2, right: centerX + width / 2, bottom: centerY + height / 2, width, height };

  const wordStart = design.layout === "one-word" ? caption.words?.[spokenWordIndex(caption, time)]?.start ??
    caption.s + (spokenWordIndex(caption, time) / tokens(caption.t).length) * (caption.e - caption.s) : caption.s;
  const letterCount = laid.reduce((sum, item) => sum + item.layout.lines.reduce((n, line) => n + line.words.reduce((m, word) => m + word.runs.reduce((c, run) => c + run.clusters.length, 0), 0), 0), 0);
  const own = motionAt(design.motion, time - wordStart, caption.e - caption.s, letterCount, input.reducedMotion || input.settled);
  const extra = input.motion;
  const spoken = design.layout === "one-word" ? null : spokenWordIndex(caption, time);
  const highlight = caption.words?.length ? spoken : null;
  const em = laid[0].layout.fontSizePx;

  ctx.save();
  ctx.globalAlpha *= own.alpha * (extra?.opacity ?? 1) * (style.opacity ?? 1);
  ctx.translate(centerX + (extra?.xEm ?? 0) * em, centerY + own.dy * canvasH + (extra?.yEm ?? 0) * em);
  const scale = own.scale * (extra?.scale ?? 1);
  ctx.scale(scale, scale);
  if (extra?.rotationRad) ctx.rotate(extra.rotationRad);
  ctx.translate(-centerX, -centerY);
  if (design.layout === "lower-bar") {
    const pad = em * 0.45;
    box(ctx, bounds.left - pad, bounds.top - pad * 0.5, width + pad * 2, height + pad, em * 0.3, "rgba(0,0,0,0.62)");
  }
  let top = bounds.top;
  let letters = own.letters;
  for (const item of laid) {
    for (const line of item.layout.lines) {
      const lineHeight = line.fontSizePx * 1.18;
      const x = design.layout === "stacked-left" ? bounds.left : centerX - line.width / 2;
      paintLine({ ctx, line, x, y: top + lineHeight / 2, style: item.style, letters, highlight, firstWord: item.block.first }, design.look, item.block.role);
      letters -= line.words.reduce((m, word) => m + word.runs.reduce((c, run) => c + run.clusters.length, 0), 0);
      top += lineHeight;
    }
  }
  ctx.restore();
  return { centerX, centerY, bounds };
}

/** The big title that goes behind the person. The caller draws the cut-out person after it. */
export function paintBehindTitle(
  ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, title: BehindTitle, elapsed: number,
  style: RenderStyle, look: Look, reducedMotion = false,
) {
  const base: RenderStyle = { ...style, fontSize: 0.2, maxLineWidth: 0.96, italic: false };
  const laid = layOut(ctx, { text: title.text, scale: 1, role: "big", first: 0 }, canvasW, base);
  // Grow short titles to fill the width, so the person only covers part of each letter.
  const fill = Math.min(1.7, (canvasW * 0.94) / Math.max(1, laid.width));
  const big = layOut(ctx, { text: title.text, scale: fill, role: "big", first: 0 }, canvasW, base);
  // Starts visible, so a preview paused on the first frame shows the title.
  const p = reducedMotion ? 1 : clamp01(elapsed / 0.3);
  // Never cut off at the top of the picture, however high the head is.
  const centerY = Math.max(title.y * canvasH, big.height * 0.48);
  ctx.save();
  ctx.globalAlpha *= 0.45 + 0.55 * p;
  ctx.translate(canvasW / 2, centerY);
  const scale = 0.85 + 0.15 * easeOut(p);
  ctx.scale(scale, scale);
  ctx.translate(-canvasW / 2, -centerY);
  let top = centerY - big.height / 2;
  for (const line of big.layout.lines) {
    const lineHeight = line.fontSizePx * 1.18;
    paintLine({ ctx, line, x: canvasW / 2 - line.width / 2, y: top + lineHeight / 2, style: big.style, letters: Number.MAX_SAFE_INTEGER, highlight: null, firstWord: 0 },
      look === "none" || look === "clean" ? "gold-3d" : look === "brand" ? "gold-3d" : look, "big");
    top += lineHeight;
  }
  ctx.restore();
}

export function paintBadges(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, badges: readonly Badge[], time: number, style: RenderStyle, reducedMotion = false, topClear = 0.07) {
  const used = new Map<string, number>();
  for (const badge of badges) {
    if (time * 1000 < badge.startMs || time * 1000 >= badge.endMs || !badge.text.trim()) continue;
    const laid = layOut(ctx, { text: badge.text, scale: 1, role: "body", first: 0 }, canvasW, { ...style, fontSize: 0.055, maxLineWidth: 0.6, italic: false });
    const size = laid.layout.fontSizePx;
    const w = laid.width + size * 1.1;
    const h = laid.height + size * 0.5;
    const stacked = used.get(badge.corner) ?? 0;
    used.set(badge.corner, stacked + h + size * 0.3);
    const left = badge.corner.endsWith("left") ? canvasW * 0.05 : canvasW * 0.95 - w;
    const top = badge.corner.startsWith("top") ? canvasH * topClear + stacked : canvasH * 0.82 - h - stacked;
    const p = reducedMotion ? 1 : clamp01((time - badge.startMs / 1000) / 0.3);
    ctx.save();
    ctx.translate(left + w / 2, top + h / 2);
    ctx.scale(backOut(p) * 0.4 + 0.6, backOut(p) * 0.4 + 0.6);
    ctx.rotate(badge.corner.endsWith("left") ? -0.05 : 0.05);
    ctx.translate(-(left + w / 2), -(top + h / 2));
    ctx.globalAlpha *= 0.45 + 0.55 * p;
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = size * 0.4;
    box(ctx, left, top, w, h, h / 2.4, BRAND.copper);
    let y = top + size * 0.25;
    for (const line of laid.layout.lines) {
      const lineHeight = line.fontSizePx * 1.18;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.shadowColor = "transparent";
      runs({ ctx, line, x: left + (w - line.width) / 2, y: y + lineHeight / 2, style: laid.style, letters: Number.MAX_SAFE_INTEGER, highlight: null, firstWord: 0 }, () => "#ffffff", false);
      y += lineHeight;
    }
    ctx.restore();
  }
}

export function paintProgressBar(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, time: number, duration: number) {
  if (!(duration > 0)) return;
  const height = Math.max(4, Math.round(canvasH * 0.006));
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.fillRect(0, canvasH - height, canvasW, height);
  ctx.fillStyle = BRAND.copper;
  ctx.fillRect(0, canvasH - height, canvasW * clamp01(time / duration), height);
  ctx.restore();
}
