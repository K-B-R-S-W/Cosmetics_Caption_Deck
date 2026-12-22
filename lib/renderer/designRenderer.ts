/**
 * Draws captions in a design layout and look, and the frame extras (title behind the person, badges,
 * progress bar). Pure functions of the time, so the preview and the exported video match.
 */
import { BRAND, type BrandKit, fallbackKeyWord, type Badge, type BehindTitle, type DesignSettings, type Look, type Motion } from "../captions/design";
import type { CaptionMotion } from "../captions/motion";
import type { RuleStyle } from "../captions/scene";
import { BACK_EFFECTS, paintEffect, seedOf, shineAt } from "./effects";
import { EASING, exitAsEntrance, loopAt, poseAt } from "./keyframes";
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

/** The caption's own word highlight colour, used instead of the look's when chosen. */
type Mine = Readonly<{ color: string }>;
type Paint = Readonly<{ ctx: CanvasRenderingContext2D; line: Line; x: number; y: number; style: Resolved; letters: number; highlight: number | null; firstWord: number; brand?: BrandKit; mine?: Mine }>;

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
        const index = firstWord + word.tokenIndex;
        // 3D sides are drawn with an offset and keep their own colour.
        ctx.fillStyle = paint.mine && index === paint.highlight && dx === 0 && dy === 0 ? paint.mine.color : pick(index);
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
    box(ctx, x - pad, y - size * 0.62, line.width + pad * 2, size * 1.22, size * 0.22, (paint.brand ?? BRAND).copper);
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
  const accent = look === "brand" ? (paint.brand ?? BRAND).light : look === "neon" ? "#7dfcff" : "#ffd23f";
  runs({ ...paint, style: outlined(look === "clean" ? 0.04 : 0.12, "#111111") }, lit("#ffffff", accent), true);
}

type Paints = Readonly<{
  color: string; color2?: string; outlineColor: string; outlineWidth: number; boxColor?: string; glowColor?: string; depthColor?: string;
  /** Where a moving shine band crosses the line, 0 to 1. */
  shine?: number;
}>;

/** A look written as plain colours, so any one of them can be changed and the rest kept. */
export function lookPaints(look: Look, style: Pick<Resolved, "fillColor" | "outlineColor" | "outlineWidthEm">, brand: BrandKit = BRAND): Paints {
  switch (look) {
    case "gold-3d": return { color: "#fff3a8", color2: "#ff9a1f", outlineColor: "#5a2a10", outlineWidth: 0.05, depthColor: "#7a3f10" };
    case "clean": return { color: "#ffffff", outlineColor: "#111111", outlineWidth: 0.04 };
    case "neon": return { color: "#ffffff", outlineColor: "#ff3df0", outlineWidth: 0.06, glowColor: "#ff3df0" };
    case "marker": return { color: "#141414", outlineColor: "#111111", outlineWidth: 0, boxColor: "#ffd23f" };
    case "gradient": return { color: "#ff4d8d", color2: "#ffb03a", outlineColor: "#ffffff", outlineWidth: 0.16 };
    case "brand": return { color: "#ffffff", outlineColor: brand.deep, outlineWidth: 0, boxColor: brand.copper };
    default: return { color: style.fillColor, outlineColor: style.outlineColor, outlineWidth: style.outlineWidthEm };
  }
}

const COLOUR_KEYS = ["color", "color2", "outlineColor", "outlineWidth", "boxColor", "glowColor", "depthColor"] as const;
export const recolours = (rule: RuleStyle) => COLOUR_KEYS.some((key) => rule[key] !== undefined);

export function mergePaints(look: Paints, rule: RuleStyle): Paints {
  const effect = (own: string | undefined, inherited: string | undefined) => (own === "none" ? undefined : own ?? inherited);
  return {
    color: rule.color ?? look.color,
    // A new single colour replaces the look's gradient.
    color2: rule.color2 ?? (rule.color ? undefined : look.color2),
    outlineColor: rule.outlineColor ?? look.outlineColor,
    // A new text colour drops the look's box, which was chosen for the look's own text colour
    // (pink on a copper box cannot be read), and keeps the words readable with a dark edge.
    outlineWidth: rule.outlineWidth ?? ((rule.outlineColor || (rule.color && !rule.boxColor && look.boxColor)) && look.outlineWidth === 0 ? 0.08 : look.outlineWidth),
    boxColor: rule.boxColor === undefined && rule.color && look.boxColor ? undefined : effect(rule.boxColor, look.boxColor),
    glowColor: effect(rule.glowColor, look.glowColor),
    depthColor: effect(rule.depthColor, look.depthColor),
  };
}

/** A colour moved part of the way to white. */
function lighten(hex: string, amount: number): string {
  if (!/^#[0-9a-f]{6}$/iu.test(hex)) return hex;
  return `#${[1, 3, 5].map((i) => { const value = parseInt(hex.slice(i, i + 2), 16); return Math.round(value + (255 - value) * amount).toString(16).padStart(2, "0"); }).join("")}`;
}

/** One line in chosen colours: box, 3D depth, glow, outline and fill, in that order. */
function paintCustomLine(paint: Paint, paints: Paints) {
  const { ctx, line, x, y, style } = paint;
  const size = line.fontSizePx;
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
  if (paints.boxColor) box(ctx, x - size * 0.2, y - size * 0.62, line.width + size * 0.4, size * 1.22, size * 0.18, paints.boxColor);
  if (paints.depthColor) {
    const depth = Math.max(2, Math.round(size * 0.07));
    const edge = outlined(Math.max(0.08, paints.outlineWidth), paints.depthColor);
    for (let d = depth; d > 0; d -= 1) runs({ ...paint, style: edge }, () => paints.depthColor!, d === depth, d * 0.6, d);
  }
  if (paints.glowColor) {
    ctx.shadowColor = paints.glowColor;
    ctx.shadowBlur = size * 0.45;
  } else if (!paints.boxColor) {
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = size * 0.22;
    ctx.shadowOffsetY = size * 0.06;
  }
  let fill: string | CanvasGradient = paints.color2 ? verticalGradient(ctx, y, size, paints.color, paints.color2) : paints.color;
  if (paints.shine !== undefined && !paints.color2) {
    const band = ctx.createLinearGradient(x, y, x + line.width, y);
    const at = paints.shine;
    const stop = (offset: number, colour: string) => { if (offset > 0 && offset < 1) band.addColorStop(offset, colour); };
    band.addColorStop(0, paints.color);
    // A soft band, only part way to white, so every letter stays readable.
    stop(at - 0.2, paints.color);
    stop(at, lighten(paints.color, 0.55));
    stop(at + 0.2, paints.color);
    band.addColorStop(1, paints.color);
    fill = band;
  }
  runs({ ...paint, style: outlined(paints.outlineWidth, paints.outlineColor) }, () => fill, paints.outlineWidth > 0);
}


export type Entry = Readonly<{ dx: number; dy: number; scale: number; alpha: number; rotation: number }>;

/**
 * Where a rule's entrance is, `elapsed` seconds in. `offX` and `offY` are how far the text has
 * to travel to start fully outside the frame.
 */
export function entryAt(rule: RuleStyle, elapsed: number, off: Readonly<{ top: number; bottom: number; left: number; right: number }>, settled = false): Entry {
  const rest = { dx: 0, dy: 0, scale: 1, alpha: 1, rotation: 0 };
  const from = rule.from ?? "none";
  if (settled || from === "none") return rest;
  const t = clamp01(elapsed / (rule.duration ?? 0.45));
  if (t >= 1) return rest;
  const left = 1 - EASING[rule.ease ?? "smooth"](t);
  switch (from) {
    case "top": return { ...rest, dy: -off.top * left };
    case "bottom": return { ...rest, dy: off.bottom * left };
    case "left": return { ...rest, dx: -off.left * left };
    case "right": return { ...rest, dx: off.right * left };
    case "zoom": return { ...rest, scale: Math.max(0.05, 1 - 0.85 * left), alpha: 0.3 + 0.7 * t };
    case "spin": return { ...rest, scale: Math.max(0.05, 1 - 0.85 * left), rotation: -Math.PI * left, alpha: 0.3 + 0.7 * t };
    default: return { ...rest, alpha: 0.2 + 0.8 * t };
  }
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
  /** Instructions for these words, and when they appeared. */
  rule?: RuleStyle;
  start?: number;
}>;

/** `fit` is the share of the asked keyframe growth that fitted in the frame (1 when it all fitted). */
export type DesignPlacement = Readonly<{ centerX: number; centerY: number; bounds: PixelRect; fit?: number }>;

export function paintDesignCaption(input: DesignCaptionInput): DesignPlacement | null {
  const { ctx, canvasW, canvasH, time, caption, design } = input;
  const rule = input.rule ?? {};
  const brand = design.brand ?? BRAND;
  const style: RenderStyle = !input.rule ? input.style : {
    ...input.style,
    fontSize: (input.style.fontSize ?? input.style.fs) * (rule.size ?? 1),
    ...(rule.font ? { fontFamily: rule.font } : {}),
    ...(rule.sinhalaFont && input.style.sinhalaRendering !== "fm-abhaya" ? { sinhalaFontFamily: rule.sinhalaFont } : {}),
  };
  const laid = blocksFor(design, caption, time).map((block) => layOut(ctx, block, canvasW, style));
  if (laid.length === 0) return null;
  const height = laid.reduce((sum, item) => sum + item.height, 0);
  const width = Math.max(...laid.map((item) => item.width));
  const still = Boolean(input.reducedMotion || input.settled);
  const appeared = input.start ?? caption.s;
  const elapsed = time - appeared;
  const length = caption.e - appeared;
  const baseY = rule.y ?? (design.layout === "lower-bar" ? 0.82 : style.placement?.y ?? style.yPosition ?? 0.72);
  const baseX = rule.x ?? style.placement?.x ?? 0.5;
  // Keyframe steps move the words on from where the instruction puts them. A paused preview shows them settled where they are at that moment.
  const pose = poseAt({ x: baseX, y: baseY, size: rule.size ?? 1, rotation: rule.rotation ?? 0, opacity: rule.opacity ?? 1, color: rule.color }, rule.keys, elapsed, length);
  const wantedY = pose.y;
  // How wide the words end up once a keyframe step has grown or shrunk them.
  const asked = pose.size / (rule.size ?? 1);
  const wantedX = pose.x;
  // Growing never pushes the words past the sides of the frame.
  const grow = Math.min(asked, Math.max(1, (canvasW * 0.96) / Math.max(1, width)));
  const shownWidth = width * grow;
  const centerY = Math.min(canvasH * 0.96 - height / 2, Math.max(canvasH * 0.04 + height / 2, wantedY * canvasH));
  const centerX = design.layout === "stacked-left" && rule.x === undefined && !rule.keys?.some((key) => key.x !== undefined) ? canvasW * 0.07 + width / 2
    // Kept inside the frame from side to side, as it is from top to bottom.
    : shownWidth >= canvasW * 0.92 ? canvasW / 2 : Math.min(canvasW * 0.96 - shownWidth / 2, Math.max(canvasW * 0.04 + shownWidth / 2, wantedX * canvasW));
  const bounds = { left: centerX - width / 2, top: centerY - height / 2, right: centerX + width / 2, bottom: centerY + height / 2, width, height };

  const wordStart = design.layout === "one-word" ? caption.words?.[spokenWordIndex(caption, time)]?.start ??
    caption.s + (spokenWordIndex(caption, time) / tokens(caption.t).length) * (caption.e - caption.s) : input.start ?? caption.s;
  const letterCount = laid.reduce((sum, item) => sum + item.layout.lines.reduce((n, line) => n + line.words.reduce((m, word) => m + word.runs.reduce((c, run) => c + run.clusters.length, 0), 0), 0), 0);
  // A rule with its own entrance replaces the template's motion.
  const own = motionAt(rule.from ? "none" : design.motion, time - wordStart, caption.e - caption.s, letterCount, still);
  const off = { top: bounds.bottom, bottom: canvasH - bounds.top, left: bounds.right, right: canvasW - bounds.left };
  const entry = entryAt(rule, elapsed, off, still);
  // The exit is an entrance played backwards from the end.
  const exit = rule.exit && rule.exit !== "none" && !still ? entryAt(exitAsEntrance(rule), length - elapsed, off) : null;
  const extra = input.motion;
  const spoken = design.layout === "one-word" ? null : spokenWordIndex(caption, time);
  const highlight = caption.words?.length && design.highlight !== "off" ? spoken : null;
  const settings = caption.highlight;
  const mineOn = design.highlight === "mine" && settings && (settings.mode ?? (settings.enabled ? "active-word" : "off")) !== "off";
  const mineBox = mineOn && settings.activeWordBox.enabled ? settings.activeWordBox : null;
  const mine: Mine | undefined = mineOn ? { color: mineBox ? mineBox.textColor : settings.activeWordTextColor } : undefined;
  const em = laid[0].layout.fontSizePx;
  const wobble = still ? loopAt(undefined, 1, 0, em) : loopAt(rule.loop, rule.loopSpeed ?? 1, elapsed, em);
  const out = exit ?? { dx: 0, dy: 0, scale: 1, alpha: 1, rotation: 0 };
  const effects = rule.effects ?? [];
  const seed = seedOf(`${caption.cueId ?? ""}:${caption.t}`);
  const effectTime = still ? 0.6 : elapsed;
  const area = { left: bounds.left - em * 0.3, top: bounds.top - em * 0.3, width: width + em * 0.6, height: height + em * 0.6 };
  const screen = { left: 0, top: 0, width: canvasW, height: canvasH };
  const alpha = own.alpha * entry.alpha * out.alpha * wobble.alpha * pose.opacity * (extra?.opacity ?? 1) * (style.opacity ?? 1);
  const drawEffects = (back: boolean, onScreen: boolean) => {
    for (const effect of effects) {
      if (effect === "shine" || BACK_EFFECTS.has(effect) !== back || (rule.effectArea === "screen") !== onScreen) continue;
      paintEffect(ctx, effect, onScreen ? screen : area, effectTime, em, seed, rule.effectColor);
    }
  };
  if (effects.length && rule.effectArea === "screen") {
    ctx.save();
    ctx.globalAlpha *= Math.min(1, alpha * 1.5);
    drawEffects(true, true);
    ctx.restore();
  }

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(centerX + entry.dx + out.dx + wobble.dx + (extra?.xEm ?? 0) * em, centerY + entry.dy + out.dy + wobble.dy + own.dy * canvasH + (extra?.yEm ?? 0) * em);
  const scale = own.scale * entry.scale * out.scale * wobble.scale * grow * (extra?.scale ?? 1);
  ctx.scale(scale, scale);
  const turn = (extra?.rotationRad ?? 0) + entry.rotation + out.rotation + wobble.rotation + (pose.rotation * Math.PI) / 180;
  if (turn) ctx.rotate(turn);
  ctx.translate(-centerX, -centerY);
  drawEffects(true, false);
  const shine = effects.includes("shine") ? shineAt(effectTime) : undefined;
  const custom = recolours(rule) || pose.color !== rule.color || shine !== undefined || wobble.glow > 0;
  const paintsFor = (item: Resolved): Paints => {
    const merged = mergePaints(lookPaints(design.look, item, brand), { ...rule, ...(pose.color ? { color: pose.color } : {}) });
    return { ...merged, ...(shine !== undefined ? { shine } : {}), ...(wobble.glow > 0 ? { glowColor: merged.glowColor ?? merged.color } : {}) };
  };
  if (wobble.glow > 0) ctx.shadowBlur = em * 0.2 * wobble.glow;
  if (design.layout === "lower-bar" && !custom) {
    const pad = em * 0.45;
    box(ctx, bounds.left - pad, bounds.top - pad * 0.5, width + pad * 2, height + pad, em * 0.3, "rgba(0,0,0,0.62)");
  }
  let top = bounds.top;
  let letters = own.letters;
  for (const item of laid) {
    for (const line of item.layout.lines) {
      const lineHeight = line.fontSizePx * 1.18;
      const x = design.layout === "stacked-left" ? bounds.left : centerX - line.width / 2;
      const paint = { ctx, line, x, y: top + lineHeight / 2, style: item.style, letters, highlight, firstWord: item.block.first, brand, mine };
      if (mineBox && highlight !== null) {
        let wordX = x;
        for (const word of line.words) {
          wordX += word.leadingSpaceWidth;
          const wordWidth = word.runs.reduce((sum, run) => sum + run.width, 0);
          if (item.block.first + word.tokenIndex === highlight) {
            const pad = line.fontSizePx * mineBox.paddingEm;
            ctx.save();
            ctx.globalAlpha *= mineBox.opacity;
            box(ctx, wordX - pad, top - pad + lineHeight * 0.05, wordWidth + pad * 2, lineHeight * 0.9 + pad * 2, line.fontSizePx * mineBox.radiusEm, mineBox.fillColor);
            ctx.restore();
          }
          wordX += wordWidth;
        }
      }
      if (custom) paintCustomLine(paint, paintsFor(item.style));
      else paintLine(paint, design.look, item.block.role);
      letters -= line.words.reduce((m, word) => m + word.runs.reduce((c, run) => c + run.clusters.length, 0), 0);
      top += lineHeight;
    }
  }
  drawEffects(false, false);
  ctx.restore();
  if (effects.length && rule.effectArea === "screen") {
    ctx.save();
    ctx.globalAlpha *= Math.min(1, alpha * 1.5);
    drawEffects(false, true);
    ctx.restore();
  }
  // What is picked on the preview is the size shown, after keyframe growth.
  const shown = { left: centerX - shownWidth / 2, top: centerY - (height * grow) / 2, right: centerX + shownWidth / 2, bottom: centerY + (height * grow) / 2, width: shownWidth, height: height * grow };
  return { centerX, centerY, bounds: shown, fit: asked > 0 ? grow / asked : 1 };
}

/** The big title that goes behind the person. The caller draws the cut-out person after it. */
export function paintBehindTitle(
  ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, title: BehindTitle, elapsed: number,
  style: RenderStyle, look: Look, reducedMotion = false, brand?: BrandKit,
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
  const placed = { centerX: canvasW / 2, centerY, width: big.width, height: big.height };
  ctx.save();
  ctx.globalAlpha *= 0.45 + 0.55 * p;
  ctx.translate(canvasW / 2, centerY);
  const scale = 0.85 + 0.15 * easeOut(p);
  ctx.scale(scale, scale);
  ctx.translate(-canvasW / 2, -centerY);
  let top = centerY - big.height / 2;
  for (const line of big.layout.lines) {
    const lineHeight = line.fontSizePx * 1.18;
    paintLine({ ctx, line, x: canvasW / 2 - line.width / 2, y: top + lineHeight / 2, style: big.style, letters: Number.MAX_SAFE_INTEGER, highlight: null, firstWord: 0, brand },
      look === "none" || look === "clean" ? "gold-3d" : look === "brand" ? "gold-3d" : look, "big");
    top += lineHeight;
  }
  ctx.restore();
  return placed;
}

export function paintBadges(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, badges: readonly Badge[], time: number, style: RenderStyle, reducedMotion = false, topClear = 0.07, fill: string = BRAND.copper) {
  const used = new Map<string, number>();
  const placed: { id: string; centerX: number; centerY: number; width: number; height: number }[] = [];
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
    placed.push({ id: badge.id, centerX: left + w / 2, centerY: top + h / 2, width: w, height: h });
    const p = reducedMotion ? 1 : clamp01((time - badge.startMs / 1000) / 0.3);
    ctx.save();
    ctx.translate(left + w / 2, top + h / 2);
    ctx.scale(backOut(p) * 0.4 + 0.6, backOut(p) * 0.4 + 0.6);
    ctx.rotate(badge.corner.endsWith("left") ? -0.05 : 0.05);
    ctx.translate(-(left + w / 2), -(top + h / 2));
    ctx.globalAlpha *= 0.45 + 0.55 * p;
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = size * 0.4;
    box(ctx, left, top, w, h, h / 2.4, fill);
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
  return placed;
}

export function paintProgressBar(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, time: number, duration: number, color: string = BRAND.copper) {
  if (!(duration > 0)) return;
  const height = Math.max(4, Math.round(canvasH * 0.006));
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.fillRect(0, canvasH - height, canvasW, height);
  ctx.fillStyle = color;
  ctx.fillRect(0, canvasH - height, canvasW * clamp01(time / duration), height);
  ctx.restore();
}
