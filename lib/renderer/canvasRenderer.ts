export interface RenderCaption {
  s: number;
  e: number;
  t: string;
  style?: RenderStyle;
}

export interface RenderStyle {
  lay: "over" | "bar" | "above";
  fs: number;
  fc: string;
  sc: string;
  sw: number;
  bold: boolean;
  bar: number;
  pill: boolean;
  yPosition?: number;
  placement?: {
    x: number;
    y: number;
    clampToFrame: boolean;
    snapToSafeZone: boolean;
  };
  fontFamily?: "noto-sans-sinhala" | "inter";
  fontSize?: number;
  fontWeight?: 400 | 700;
  italic?: boolean;
  letterSpacingEm?: number;
  lineHeight?: number;
  alignment?: "left" | "center" | "right";
  fillColor?: string;
  outlineColor?: string;
  outlineWidthEm?: number;
  shadowColor?: string;
  shadowBlurEm?: number;
  shadowOffsetXEm?: number;
  shadowOffsetYEm?: number;
  background?: {
    mode: "none" | "box" | "pill";
    color: string;
    opacity: number;
    paddingEm: number;
    radiusEm: number;
  };
  maxLineWidth?: number;
}

type PreparedRun = Readonly<{
  text: string;
  family: "Inter" | "Noto Sans Sinhala";
  width: number;
}>;

export type PreparedCaptionLayout = Readonly<{
  lines: readonly Readonly<{ runs: readonly PreparedRun[]; width: number }>[];
  fontSizePx: number;
  lineHeightPx: number;
  maxWidthPx: number;
}>;

export type PaintFrameResult = Readonly<{
  captionPlacement: CaptionPlacementResult | null;
}>;

const layoutCache = new Map<string, PreparedCaptionLayout>();

export function clearCaptionLayoutCacheForTests(): void {
  layoutCache.clear();
}

function graphemes(text: string): string[] {
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(text), (item) => item.segment);
  }
  return Array.from(text);
}

function isSinhala(value: string): boolean {
  return /[\u0d80-\u0dff]/u.test(value);
}

function resolved(style: RenderStyle) {
  return {
    fontFamily: style.fontFamily ?? "inter",
    fontSize: style.fontSize ?? style.fs,
    fontWeight: style.fontWeight ?? (style.bold ? 700 : 400),
    italic: style.italic ?? false,
    letterSpacingEm: style.letterSpacingEm ?? 0,
    lineHeight: style.lineHeight ?? 1.35,
    alignment: style.alignment ?? "center",
    fillColor: style.fillColor ?? style.fc,
    outlineColor: style.outlineColor ?? style.sc,
    outlineWidthEm: style.outlineWidthEm ?? style.sw,
    shadowColor: style.shadowColor ?? "rgba(0,0,0,0.55)",
    shadowBlurEm: style.shadowBlurEm ?? 0.15,
    shadowOffsetXEm: style.shadowOffsetXEm ?? 0,
    shadowOffsetYEm: style.shadowOffsetYEm ?? 0,
    background: style.background ?? {
      mode: style.pill ? "pill" as const : "none" as const,
      color: "black",
      opacity: 0.65,
      paddingEm: 0.45,
      radiusEm: 0.25,
    },
    maxLineWidth: style.maxLineWidth ?? 0.9,
  };
}

function fontString(style: ReturnType<typeof resolved>, family: string, fontSizePx: number) {
  return `${style.italic ? "italic " : ""}${style.fontWeight} ${fontSizePx}px "${family}"`;
}

function measureRun(
  ctx: CanvasRenderingContext2D,
  text: string,
  family: PreparedRun["family"],
  fontSizePx: number,
  style: ReturnType<typeof resolved>,
): number {
  ctx.font = fontString(style, family, fontSizePx);
  const pieces = graphemes(text);
  return pieces.reduce((sum, piece) => sum + ctx.measureText(piece).width, 0) +
    Math.max(0, pieces.length - 1) * fontSizePx * style.letterSpacingEm;
}

function prepareRuns(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSizePx: number,
  style: ReturnType<typeof resolved>,
): PreparedRun[] {
  const runs: Array<{ text: string; family: PreparedRun["family"] }> = [];
  for (const cluster of graphemes(text)) {
    const last = runs.at(-1);
    const family = /^\s+$/u.test(cluster) && last
      ? last.family
      : isSinhala(cluster) || style.fontFamily === "noto-sans-sinhala"
        ? "Noto Sans Sinhala"
        : "Inter";
    if (last?.family === family) last.text += cluster;
    else runs.push({ text: cluster, family });
  }
  return runs.map((run) => ({
    ...run,
    width: measureRun(ctx, run.text, run.family, fontSizePx, style),
  }));
}

export function prepareCaptionLayout(
  ctx: CanvasRenderingContext2D,
  text: string,
  canvasW: number,
  styleInput: RenderStyle,
): PreparedCaptionLayout {
  const style = resolved(styleInput);
  const fontSizePx = Math.round(canvasW * style.fontSize);
  const maxWidthPx = canvasW * style.maxLineWidth;
  const key = JSON.stringify([text, canvasW, style]);
  const cached = layoutCache.get(key);
  if (cached) return cached;
  const words = text.trim().split(/\s+/u).filter(Boolean);
  const lineTexts: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    const width = prepareRuns(ctx, candidate, fontSizePx, style)
      .reduce((sum, run) => sum + run.width, 0);
    if (width > maxWidthPx && current) {
      lineTexts.push(current);
      current = word;
    } else current = candidate;
  }
  if (current) lineTexts.push(current);
  const lines = lineTexts.map((line) => {
    const runs = prepareRuns(ctx, line, fontSizePx, style);
    return { runs, width: runs.reduce((sum, run) => sum + run.width, 0) };
  });
  const prepared = {
    lines,
    fontSizePx,
    lineHeightPx: fontSizePx * style.lineHeight,
    maxWidthPx,
  };
  layoutCache.set(key, prepared);
  return prepared;
}

export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const fallback: RenderStyle = {
    lay: "over", fs: 1, fc: "white", sc: "black", sw: 0, bold: false,
    bar: 0, pill: false, maxLineWidth: maxW,
  };
  return prepareCaptionLayout(ctx, text, 1, fallback).lines.map((line) =>
    line.runs.map((run) => run.text).join("")
  );
}

function drawRun(
  ctx: CanvasRenderingContext2D,
  run: PreparedRun,
  x: number,
  y: number,
  fontSizePx: number,
  style: ReturnType<typeof resolved>,
) {
  ctx.font = fontString(style, run.family, fontSizePx);
  let cursor = x;
  for (const cluster of graphemes(run.text)) {
    const width = ctx.measureText(cluster).width;
    if (style.outlineWidthEm > 0) ctx.strokeText(cluster, cursor, y);
    ctx.fillText(cluster, cursor, y);
    cursor += width + fontSizePx * style.letterSpacingEm;
  }
}

export function paintFrame(
  ctx: CanvasRenderingContext2D,
  videoSrc: CanvasImageSource,
  canvasW: number,
  canvasH: number,
  currentTimeSec: number,
  captions: RenderCaption[],
  globalStyle: RenderStyle,
  sourceW: number,
  sourceH: number,
): PaintFrameResult {
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, canvasW, canvasH);
  const activeCaption = captions.find((caption) =>
    currentTimeSec >= caption.s && currentTimeSec < caption.e
  );
  const styleInput = activeCaption?.style ?? globalStyle;
  const barHeight = styleInput.lay === "bar" || styleInput.lay === "above"
    ? canvasH * styleInput.bar
    : 0;
  const scale = Math.min(canvasW / sourceW, (canvasH - barHeight) / sourceH);
  const dw = sourceW * scale;
  const dh = sourceH * scale;
  const videoY = styleInput.lay === "above"
    ? barHeight
    : styleInput.lay === "bar" ? 0 : (canvasH - dh) / 2;
  ctx.drawImage(videoSrc, (canvasW - dw) / 2, videoY, dw, dh);
  if (!activeCaption?.t) return { captionPlacement: null };

  const style = resolved(styleInput);
  const layout = prepareCaptionLayout(ctx, activeCaption.t, canvasW, styleInput);
  const requestedY = styleInput.lay === "bar"
    ? canvasH - barHeight / 2
    : styleInput.lay === "above"
      ? barHeight / 2
      : (styleInput.placement?.y ?? styleInput.yPosition ?? 0.72) * canvasH;
  const widest = Math.max(0, ...layout.lines.map((line) => line.width));
  const padX = style.background.mode !== "none"
    ? layout.fontSizePx * style.background.paddingEm
    : 0;
  const padY = style.background.mode !== "none" ? padX * 0.55 : 0;
  const placement = placeCaptionBox(canvasW, canvasH, {
    contentWidth: widest,
    contentHeight: layout.lines.length * layout.lineHeightPx,
    backgroundPaddingX: padX,
    backgroundPaddingY: padY,
    outlineWidth: layout.fontSizePx * style.outlineWidthEm,
    shadowBlur: layout.fontSizePx * style.shadowBlurEm,
    shadowOffsetX: layout.fontSizePx * style.shadowOffsetXEm,
    shadowOffsetY: layout.fontSizePx * style.shadowOffsetYEm,
  }, styleInput.lay === "over"
    ? styleInput.placement ?? {
      x: 0.5,
      y: styleInput.yPosition ?? 0.72,
      clampToFrame: true,
      snapToSafeZone: false,
    }
    : {
      x: 0.5,
      y: requestedY / canvasH,
      clampToFrame: false,
      snapToSafeZone: false,
    });
  const centerY = placement.centerY;
  const y0 = centerY - layout.lines.length * layout.lineHeightPx / 2;
  const left = placement.centerX - widest / 2;

  if (style.background.mode !== "none") {
    ctx.save();
    ctx.globalAlpha = style.background.opacity;
    ctx.fillStyle = style.background.color;
    ctx.beginPath();
    const radius = style.background.mode === "pill"
      ? layout.fontSizePx * style.background.radiusEm
      : 0;
    if (radius > 0 && typeof ctx.roundRect === "function") {
      ctx.roundRect(
        left - padX,
        y0 - padY,
        widest + padX * 2,
        layout.lines.length * layout.lineHeightPx + padY * 2,
        radius,
      );
    } else {
      ctx.rect(left - padX, y0 - padY, widest + padX * 2, layout.lines.length * layout.lineHeightPx + padY * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = layout.fontSizePx * style.outlineWidthEm;
  ctx.strokeStyle = style.outlineColor;
  ctx.fillStyle = style.fillColor;
  ctx.shadowColor = style.shadowColor;
  ctx.shadowBlur = layout.fontSizePx * style.shadowBlurEm;
  ctx.shadowOffsetX = layout.fontSizePx * style.shadowOffsetXEm;
  ctx.shadowOffsetY = layout.fontSizePx * style.shadowOffsetYEm;
  layout.lines.forEach((line, index) => {
    let x = style.alignment === "center"
      ? placement.centerX - line.width / 2
      : style.alignment === "right"
        ? left + widest - line.width
        : left;
    const y = y0 + layout.lineHeightPx * index + layout.lineHeightPx / 2;
    for (const run of line.runs) {
      drawRun(ctx, run, x, y, layout.fontSizePx, style);
      x += run.width;
    }
  });
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  return { captionPlacement: placement };
}

export function paintSafeZone(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number): void {
  ctx.save();
  const definition = getSafeZone(canvasW, canvasH);
  const left = canvasW * definition.rect.left;
  const top = canvasH * definition.rect.top;
  const right = canvasW - canvasW * definition.rect.right;
  const bot = canvasH - canvasH * definition.rect.bottom;
  ctx.strokeStyle = "rgba(255,68,68,0.75)";
  ctx.lineWidth = Math.max(2, canvasW * 0.003);
  ctx.setLineDash([canvasW * 0.015, canvasW * 0.01]);
  ctx.strokeRect(left, top, canvasW - left - right, canvasH - top - bot);
  ctx.setLineDash([]);
  ctx.fillStyle = "rgba(255,68,68,0.12)";
  ctx.fillRect(canvasW - right, top, right, canvasH - top - bot);
  ctx.fillRect(0, canvasH - bot, canvasW, bot);
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = `600 ${Math.round(canvasW * 0.024)}px "Inter", sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText(definition.label, canvasW / 2, top + canvasW * 0.04);
  ctx.fillText("Social Buttons & Caption Area", canvasW / 2, canvasH - bot / 2);
  ctx.restore();
}
import {
  getSafeZone,
  placeCaptionBox,
  type CaptionPlacementResult,
} from "./placement";
