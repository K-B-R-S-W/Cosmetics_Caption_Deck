import { restylesCaptions, type DesignSettings } from "../captions/design";
import { cardsOf, coversOf, MAX_COVERS, stepOf, titleKey, type Cover, type Step } from "../captions/depth";
import { MIN_PERSON_COVERAGE, zoomAt, type PersonCutout } from "./frameEffects";
import { paintBadges, paintBehindTitle, paintDesignCaption, paintProgressBar } from "./designRenderer";
import { activePieces, pieceDepth, splitScene, type Piece } from "./sceneSplit";
import {
  DEFAULT_CAPTION_TRANSITION,
  TRANSITION_CONSTANTS,
  getCaptionTransitionProgress,
  getWordRevealProgress,
  type CaptionTransitionProgress,
  type CaptionTransition,
} from "@/lib/captions/transitions";
import { DEFAULT_EXIT, DEFAULT_LOOP, getCaptionMotion, type ExitSettings, type LoopSettings } from "@/lib/captions/motion";
import { gradeFilter, gradeTint, isNeutralGrade, type GradeSettings } from "@/lib/captions/grade";
import {
  prepareLegacyRenderRuns,
} from "@/lib/legacyFonts/rendering";
import { LEGACY_MAPPING_VERSION } from "@/lib/legacyFonts/mappingData";
import {
  fontFamilyName,
  isEnglishFontId,
  isUnicodeSinhalaFontId,
  getFontInventoryEntry,
  resolveLegacyFontId,
  supportedWeight,
  type CaptionFontWeight,
} from "@/lib/fonts/fontInventory";

let cachedCanvasFilterSupport: boolean | null = null;

export function isCanvasFilterSupported(ctx: CanvasRenderingContext2D): boolean {
  if (cachedCanvasFilterSupport !== null) return cachedCanvasFilterSupport;
  if (!("filter" in ctx)) {
    cachedCanvasFilterSupport = false;
    return false;
  }
  const original = ctx.filter;
  try {
    ctx.filter = "blur(1px)";
    cachedCanvasFilterSupport = ctx.filter === "blur(1px)";
  } catch {
    cachedCanvasFilterSupport = false;
  } finally {
    try {
      ctx.filter = original;
    } catch {
      // A rejecting setter is itself an unsupported filter implementation.
    }
  }
  return cachedCanvasFilterSupport;
}

export function resetCanvasFilterSupportForTests(): void {
  cachedCanvasFilterSupport = null;
}

export interface RenderCaption {
  /** Which caption layer this belongs to. Each layer shows its own current caption. */
  layer?: number;
  cueId?: string;
  hasPositionOverride?: boolean;
  s: number;
  e: number;
  t: string;
  style?: RenderStyle;
  words?: RenderWord[];
  highlight?: RenderHighlightSettings;
  transition?: CaptionTransition;
  /** Smart Styles: a size multiplier and colour for chosen words. Same for preview and export. */
  emphasis?: { scales: readonly number[]; colors: readonly (string | null)[] };
  /** The word design layouts make big. */
  keyWord?: number;
}

export interface RenderWord {
  text: string;
  start: number;
  end: number;
}

export interface RenderHighlightSettings {
  mode?: "off" | "active-word" | "sweep";
  /** Read-only compatibility for v13 parity fixtures. */
  enabled?: boolean;
  activeWordTextColor: string;
  activeWordBox: {
    enabled: boolean;
    fillColor: string;
    textColor: string;
    opacity: number;
    paddingEm: number;
    radiusEm: number;
  };
  sweptColor?: string;
  baseColor?: string | null;
  direction?: "ltr" | "rtl";
  keepFilled?: boolean;
  featherEm?: number;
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
  fontFamily?: string;
  sinhalaFontFamily?: string;
  sinhalaRendering?: "unicode" | "fm-abhaya";
  fontSize?: number;
  fontWeight?: 400 | 700;
  italic?: boolean;
  letterSpacingEm?: number;
  lineHeight?: number;
  alignment?: "left" | "center" | "right";
  fillColor?: string;
  textFill?: {
    mode: "solid" | "linear-gradient";
    stops: readonly [string, string] | readonly [string, string, string];
    angleDeg: number;
  };
  sinhalaFillColor?: string | null;
  englishFillColor?: string | null;
  firstWordAccentColor?: string | null;
  outlineColor?: string;
  outlineWidthEm?: number;
  shadowColor?: string;
  shadowBlurEm?: number;
  shadowOffsetXEm?: number;
  shadowOffsetYEm?: number;
  shadowPreset?: "none" | "soft" | "default" | "strong" | "darker" | "wide-blur" | "custom";
  glow?: { color: string; blurEm: number; strength: number };
  background?: {
    mode: "none" | "box" | "pill";
    color: string;
    opacity: number;
    paddingEm: number;
    radiusEm: number;
  };
  maxLineWidth?: number;
  sinhalaSizeScale?: number;
  latinSizeScale?: number;
  /** Tilt of the whole caption block in degrees, about its centre. */
  rotationDeg?: number;
  /** How solid the whole caption is, 0.1 to 1. */
  opacity?: number;
}

export type PreparedRun = Readonly<{
  text: string;
  family: string;
  width: number;
  fontSizePx: number;
  clusters: readonly Readonly<{ text: string; width: number }>[];
  script: "sinhala" | "latin";
}>;

export type PreparedWord = Readonly<{
  text: string;
  tokenIndex: number;
  runs: readonly PreparedRun[];
  width: number;
  fontSizePx: number;
  leadingSpaceWidth: number;
}>;

type PreparedLine = Readonly<{
  runs: readonly PreparedRun[];
  words: readonly PreparedWord[];
  width: number;
  fontSizePx: number;
  heightPx: number;
}>;

export type PreparedCaptionLayout = Readonly<{
  lines: readonly PreparedLine[];
  fontSizePx: number;
  lineHeightPx: number;
  maxRunFontSizePx: number;
  maxWidthPx: number;
}>;

export type PaintFrameResult = Readonly<{
  captionPlacement: CaptionPlacementResult | null;
}>;

export type PaintBackdrop =
  | Readonly<{ kind: "video" }>
  /** Captions only, on one flat colour. For chroma key. */
  | Readonly<{ kind: "key"; color: string }>
  /** Captions only, on nothing at all. For video with alpha. */
  | Readonly<{ kind: "transparent" }>;

export type PaintFrameOptions = Readonly<{
  reducedMotion?: boolean;
  /** Exit and loop animations for the whole project. */
  motion?: Readonly<{ exit: ExitSettings; loop: LoopSettings }>;
  /** Colour grade and vignette for the video picture. */
  grade?: GradeSettings;
  backdrop?: PaintBackdrop;
  /** Set on the second and later layer passes: the picture is already drawn. */
  overlay?: boolean;
  /** Layout, look and the other design add-ons. */
  design?: DesignSettings;
  /** Key lines, for the punch-in zoom. */
  zooms?: readonly Readonly<{ s: number; e: number }>[];
  /** Where the person is in a source frame. Null until the model has loaded. */
  person?: (source: CanvasImageSource) => PersonCutout | null;
  /** Length of the video, for the progress bar. */
  durationSec?: number;
  /** A paused preview: design entrances are shown finished. */
  settled?: boolean;
  /** Where only the presenter is, without people in pictures added to the video. */
  presenter?: (source: CanvasImageSource, everyone: PersonCutout, point?: Readonly<{ x: number; y: number }>) => PersonCutout | null;
  /** What a caption on the last step also goes behind, such as the clothes of someone in an added picture. */
  cover?: (source: CanvasImageSource, everyone: PersonCutout, covers: readonly Cover[]) => PersonCutout | null;
  /** Set by paintFrame: draws what sits behind someone, and every caption for titles. */
  under?: Readonly<{ captions: readonly RenderCaption[]; has: (step: Step) => boolean; paint: (step: Step) => void; style?: RenderStyle }>;
  /** When given, filled with where each movable thing was drawn, so it can be picked on the preview. */
  hits?: Hit[];
}>;

/** Something drawn that can be picked and moved on the preview, in canvas pixels. */
export type Hit = Readonly<{
  kind: "rule" | "title" | "badge"; id: string; cueId?: string;
  centerX: number; centerY: number; width: number; height: number; rotation: number;
  /** For instruction pieces: how much of a keyframe step's growth fitted in the frame. */
  fit?: number;
}>;

function drawGradedVideo(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  x: number,
  y: number,
  width: number,
  height: number,
  grade: GradeSettings | undefined,
): void {
  if (!grade || isNeutralGrade(grade)) {
    ctx.drawImage(source, x, y, width, height);
    return;
  }
  const filter = gradeFilter(grade);
  const filterOk = filter !== "" && isCanvasFilterSupported(ctx);
  if (filterOk) ctx.filter = filter;
  ctx.drawImage(source, x, y, width, height);
  if (filterOk) ctx.filter = "none";
  const tint = gradeTint(grade);
  if (tint) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = tint.alpha;
    ctx.fillStyle = tint.color;
    ctx.fillRect(x, y, width, height);
    ctx.restore();
  }
  if (grade.vignette > 0) {
    const radius = Math.hypot(width, height) / 2;
    const gradient = ctx.createRadialGradient(x + width / 2, y + height / 2, radius * 0.35, x + width / 2, y + height / 2, radius);
    gradient.addColorStop(0, "rgba(0,0,0,0)");
    gradient.addColorStop(1, `rgba(0,0,0,${(grade.vignette * 0.75).toFixed(3)})`);
    ctx.save();
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, width, height);
    ctx.restore();
  }
}

type Rect = Readonly<{ x: number; y: number; w: number; h: number }>;

const cutLayers: Partial<Record<"everyone" | "presenter" | "covers", HTMLCanvasElement>> = {};

/** The picture as drawn so far, keeping only the people in the mask. */
function cutPerson(ctx: CanvasRenderingContext2D, cutout: PersonCutout, rect: Rect, who: keyof typeof cutLayers, without?: PersonCutout | null): HTMLCanvasElement | null {
  const personLayer = cutLayers[who] ??= document.createElement("canvas");
  const { width, height } = ctx.canvas;
  if (personLayer.width !== width || personLayer.height !== height) { personLayer.width = width; personLayer.height = height; }
  const layer = personLayer.getContext("2d");
  if (!layer) return null;
  layer.globalCompositeOperation = "source-over";
  layer.clearRect(0, 0, width, height);
  layer.drawImage(ctx.canvas, 0, 0);
  layer.globalCompositeOperation = "destination-in";
  layer.drawImage(cutout.mask, rect.x, rect.y, rect.w, rect.h);
  if (without) {
    layer.globalCompositeOperation = "destination-out";
    layer.drawImage(without.mask, rect.x, rect.y, rect.w, rect.h);
  }
  layer.globalCompositeOperation = "source-over";
  return personLayer;
}

/**
 * The video picture with its grade, punch-in zoom, dimmed or blurred background and the
 * titles that sit behind the person.
 */
function drawPicture(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  rect: Rect,
  canvasW: number,
  canvasH: number,
  time: number,
  captions: readonly RenderCaption[],
  style: RenderStyle,
  options: PaintFrameOptions,
): void {
  const design = options.design;
  const zoom = design?.zoom && !options.reducedMotion ? zoomAt(options.zooms ?? [], time) : 1;
  const under = options.under;
  const everyCaption = under?.captions ?? captions;
  const title = design?.behind.find((item) => everyCaption.some((caption) => caption.cueId === item.cueId && time >= caption.s && time < caption.e));
  const titleStep = title ? stepOf(design!, titleKey(title.cueId)) : "front";
  const background = design?.background ?? "off";
  const sunk = Boolean(under?.has("behind") || under?.has("middle"));
  // The model only runs when something on screen needs to know where the person is.
  const found = (title || sunk || background !== "off") && options.person ? options.person(source) : null;
  const person = found && found.coverage >= MIN_PERSON_COVERAGE ? found : null;

  ctx.save();
  let drawn = rect;
  if (zoom !== 1) {
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    // Zoom toward the upper middle, where a speaker's face usually is.
    drawn = { x: rect.x - rect.w * (zoom - 1) / 2, y: rect.y - rect.h * (zoom - 1) * 0.35, w: rect.w * zoom, h: rect.h * zoom };
  }
  drawGradedVideo(ctx, source, drawn.x, drawn.y, drawn.w, drawn.h, options.grade);
  const layer = person ? cutPerson(ctx, person, drawn, "everyone") : null;
  // Only asked for when something sits between the presenter and an added picture.
  const onlyPresenter = layer && person && (titleStep === "middle" || under?.has("middle"))
    ? options.presenter?.(source, person, design?.presenter) ?? null : null;
  const shown = everyCaption.filter((caption) => caption.cueId && time >= caption.s && time < caption.e).map((caption) => caption.cueId!);
  // A picture card in front of the presenter is not them: a caption on the middle step stays over it.
  const cards = onlyPresenter && found && design && options.cover
    ? cardsOf(design, [...shown, ...(title && titleStep === "middle" ? [titleKey(title.cueId)] : [])]).slice(0, MAX_COVERS) : [];
  const presenterLayer = onlyPresenter ? cutPerson(ctx, onlyPresenter, drawn, "presenter", cards.length ? options.cover!(source, found!, cards) : null) : null;
  // Also with nobody in the picture: it may be a product that was pointed at.
  const wanted = found && design && options.cover && (under?.has("behind") || titleStep === "behind")
    ? coversOf(design, [...shown, ...(title && titleStep === "behind" ? [titleKey(title.cueId)] : [])]).slice(0, MAX_COVERS) : [];
  const covered = found && wanted.length ? options.cover!(source, found, wanted) : null;
  const coverLayer = covered ? cutPerson(ctx, covered, drawn, "covers") : null;
  if (layer) {
      if (background === "dim") {
        ctx.fillStyle = "rgba(0,0,0,0.5)";
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      } else if (background === "blur" && isCanvasFilterSupported(ctx)) {
        ctx.filter = `blur(${Math.round(canvasW * 0.012)}px)`;
        ctx.drawImage(ctx.canvas, 0, 0);
        ctx.filter = "none";
      }
  }
  ctx.restore();
  const paintStep = (step: Step) => {
    const caption = title && titleStep === step ? everyCaption.find((item) => item.cueId === title.cueId) : undefined;
    if (layer && title && caption) {
      const at = paintBehindTitle(ctx, canvasW, canvasH, title, time - caption.s, style, design!.look, options.reducedMotion || options.settled, design!.brand);
      options.hits?.push({ kind: "title", id: title.cueId, cueId: title.cueId, ...at, rotation: 0 });
    }
    // With nobody in the picture these are simply drawn on top of it, never lost.
    under?.paint(step);
  };
  const cover = (cut: HTMLCanvasElement) => {
    ctx.save();
    // A zoomed picture stops at its own edge, but words outside it are not cut off.
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    ctx.drawImage(cut, 0, 0);
    ctx.restore();
  };
  paintStep("behind");
  // When the presenter cannot be told apart, both steps go behind everyone.
  if (layer && !presenterLayer) paintStep("middle");
  if (layer) cover(layer);
  if (coverLayer) cover(coverLayer);
  if (!layer || presenterLayer) paintStep("middle");
  if (presenterLayer) cover(presenterLayer);
  if (titleStep === "front") paintStep("front");
}

function paintPiece(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, time: number, piece: Piece, style: RenderStyle,
  design: DesignSettings, options: PaintFrameOptions): void {
  const drawn = paintDesignCaption({
    ctx, canvasW, canvasH, time, caption: piece.caption, style: piece.caption.style ?? style, design, rule: piece.style, start: piece.start,
    reducedMotion: options.reducedMotion, settled: options.settled,
  });
  if (drawn) options.hits?.push({ kind: "rule", id: piece.ruleId, cueId: piece.caption.cueId, centerX: drawn.centerX, centerY: drawn.centerY, width: drawn.bounds.width, height: drawn.bounds.height, rotation: piece.style.rotation ?? 0, fit: drawn.fit });
}

const layoutCache = new Map<string, PreparedCaptionLayout>();
let fontReadinessEpoch = 0;

export function clearCaptionLayoutCacheForTests(): void {
  layoutCache.clear();
  fontReadinessEpoch = 0;
}

export function invalidateCaptionLayoutCacheForFontReadiness(): void {
  fontReadinessEpoch += 1;
  layoutCache.clear();
}

const ZWJ = "\u200d";

// Pieces are drawn one by one, so a piece must hold everything the font needs
// to shape it. Grapheme splitting ends a Sinhala piece after the joiner
// (ප්‍ | ර), which would draw ප් and ර apart instead of ප්‍ර. Keep a piece that
// ends with ZWJ together with the next one (rakaransaya, yansaya, ක්‍ෂ).
function graphemes(text: string): string[] {
  const pieces = typeof Intl.Segmenter === "function"
    ? Array.from(
        new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text),
        (item) => item.segment,
      )
    : Array.from(text);
  const joined: string[] = [];
  for (const piece of pieces) {
    if (joined.length > 0 && joined[joined.length - 1].endsWith(ZWJ)) {
      joined[joined.length - 1] += piece;
    } else {
      joined.push(piece);
    }
  }
  return joined;
}

function isSinhala(value: string): boolean {
  return /[\u0d80-\u0dff]/u.test(value);
}

// Approximate distance from a line's vertical center to the alphabetic
// baseline. Used only when a line mixes run sizes so every run shares it.
const SCRIPT_BASELINE_OFFSET_EM = 0.35;

export function clampCaptionRotation(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.min(180, Math.max(-180, value));
}

export function clampCaptionOpacity(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0.1, value));
}

export function clampScriptSizeScale(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 1;
  return Math.min(1.6, Math.max(0.6, value));
}

export function resolved(style: RenderStyle) {
  const englishFontId = isEnglishFontId(style.fontFamily) ? style.fontFamily : "inter";
  const sinhalaRendering = style.sinhalaRendering ?? "unicode";
  const sinhalaFontId = sinhalaRendering === "fm-abhaya"
    ? resolveLegacyFontId(style.sinhalaFontFamily)
    : isUnicodeSinhalaFontId(style.sinhalaFontFamily)
      ? style.sinhalaFontFamily
      : "noto-sans-sinhala";
  const legacyEntry = sinhalaRendering === "fm-abhaya"
    ? getFontInventoryEntry(sinhalaFontId)
    : null;
  const requestedWeight = (style.fontWeight ?? (style.bold ? 700 : 400)) as CaptionFontWeight;
  return {
    fontFamily: englishFontId,
    sinhalaFontFamily: sinhalaFontId,
    englishFamilyName: fontFamilyName(englishFontId),
    sinhalaFamilyName: fontFamilyName(sinhalaFontId),
    fallbackSinhalaFamilyName: fontFamilyName("noto-sans-sinhala"),
    legacyFontHash: legacyEntry?.sha256 ?? null,
    englishFontWeight: supportedWeight(englishFontId, requestedWeight),
    sinhalaFontWeight: supportedWeight(sinhalaFontId, requestedWeight),
    sinhalaRendering,
    fontSize: style.fontSize ?? style.fs,
    fontWeight: style.fontWeight ?? (style.bold ? 700 : 400),
    italic: style.italic ?? false,
    letterSpacingEm: style.letterSpacingEm ?? 0,
    lineHeight: style.lineHeight ?? 1.35,
    alignment: style.alignment ?? "center",
    fillColor: style.fillColor ?? style.fc,
    textFill: style.textFill ?? {
      mode: "solid" as const,
      stops: [style.fillColor ?? style.fc, style.fillColor ?? style.fc] as const,
      angleDeg: 0,
    },
    sinhalaFillColor: style.sinhalaFillColor ?? null,
    englishFillColor: style.englishFillColor ?? null,
    firstWordAccentColor: style.firstWordAccentColor ?? null,
    outlineColor: style.outlineColor ?? style.sc,
    outlineWidthEm: style.outlineWidthEm ?? style.sw,
    shadowColor: style.shadowColor ?? "rgba(0,0,0,0.55)",
    shadowBlurEm: style.shadowBlurEm ?? 0.15,
    shadowOffsetXEm: style.shadowOffsetXEm ?? 0,
    shadowOffsetYEm: style.shadowOffsetYEm ?? 0,
    shadowPreset: style.shadowPreset ?? "default",
    glow: style.glow ?? { color: "#ffffff", blurEm: 0, strength: 0 },
    background: style.background ?? {
      mode: style.pill ? "pill" as const : "none" as const,
      color: "black",
      opacity: 0.65,
      paddingEm: 0.45,
      radiusEm: 0.25,
    },
    maxLineWidth: style.maxLineWidth ?? 0.9,
    sinhalaSizeScale: clampScriptSizeScale(style.sinhalaSizeScale),
    latinSizeScale: clampScriptSizeScale(style.latinSizeScale),
    rotationDeg: clampCaptionRotation(style.rotationDeg),
    captionOpacity: clampCaptionOpacity(style.opacity),
  };
}

function scriptFontSizePx(
  fontSizePx: number,
  style: ReturnType<typeof resolved>,
  script: PreparedRun["script"],
): number {
  const scale = script === "sinhala" ? style.sinhalaSizeScale : style.latinSizeScale;
  return Math.max(1, Math.round(fontSizePx * scale));
}

function fontString(style: ReturnType<typeof resolved>, family: string, fontSizePx: number) {
  const legacy = style.sinhalaRendering === "fm-abhaya" && family === style.sinhalaFamilyName;
  const weight = legacy
    ? 400
    : family === style.sinhalaFamilyName
      ? style.sinhalaFontWeight
      : style.englishFontWeight;
  return `${!legacy && style.italic ? "italic " : ""}${weight} ${fontSizePx}px "${family}"`;
}

function fontsAreReadyForLayoutCache(
  style: ReturnType<typeof resolved>,
  fontSizePx: number,
): boolean {
  if (typeof document === "undefined") return true;
  if (typeof document.fonts?.check !== "function") return false;
  const families = style.sinhalaRendering === "fm-abhaya"
    ? [style.sinhalaFamilyName, style.englishFamilyName, style.fallbackSinhalaFamilyName]
    : [style.englishFamilyName, style.sinhalaFamilyName];
  const sizes = [...new Set([
    fontSizePx,
    scriptFontSizePx(fontSizePx, style, "sinhala"),
    scriptFontSizePx(fontSizePx, style, "latin"),
  ])];
  return [...new Set(families)].every((family) =>
    sizes.every((size) => document.fonts.check(fontString(style, family, size))));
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

function prepareRun(
  ctx: CanvasRenderingContext2D,
  text: string,
  family: PreparedRun["family"],
  fontSizePx: number,
  style: ReturnType<typeof resolved>,
  script: PreparedRun["script"],
): PreparedRun {
  ctx.font = fontString(style, family, fontSizePx);
  // FM key sequences are the drawing representation of one or more original
  // Unicode graphemes. Keep them atomic so overlay marks are never spaced or
  // wrapped away from their base.
  const pieces = style.sinhalaRendering === "fm-abhaya" && family === style.sinhalaFamilyName
    ? [text]
    : graphemes(text);
  const clusters = pieces.map((cluster) => ({
    text: cluster,
    width: ctx.measureText(cluster).width,
  }));
  return {
    text,
    family,
    clusters,
    width: clusters.reduce((sum, cluster) => sum + cluster.width, 0) +
      Math.max(0, clusters.length - 1) * fontSizePx * style.letterSpacingEm,
    fontSizePx,
    script,
  };
}

function prepareRuns(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSizePx: number,
  style: ReturnType<typeof resolved>,
): PreparedRun[] {
  if (style.sinhalaRendering === "fm-abhaya") {
    return prepareLegacyRenderRuns(text, style.sinhalaFontFamily).runs.map((run) => {
      const script = isSinhala(run.unicodeText) ? "sinhala" as const : "latin" as const;
      return prepareRun(
        ctx,
        run.drawingText,
        run.encoding === "fm"
          ? run.family
          : isSinhala(run.unicodeText)
            ? style.fallbackSinhalaFamilyName
            : style.englishFamilyName,
        scriptFontSizePx(fontSizePx, style, script),
        style,
        script,
      );
    });
  }
  const runs: Array<{ text: string; family: PreparedRun["family"]; script: PreparedRun["script"] }> = [];
  for (const cluster of graphemes(text)) {
    const last = runs.at(-1);
    const script = isSinhala(cluster) ? "sinhala" as const : "latin" as const;
    const family = /^\s+$/u.test(cluster) && last
      ? last.family
      : isSinhala(cluster)
        ? style.sinhalaFamilyName
        : style.englishFamilyName;
    if (last?.family === family && last.script === script) last.text += cluster;
    else runs.push({ text: cluster, family, script });
  }
  return runs.map((run) => prepareRun(
    ctx,
    run.text,
    run.family,
    scriptFontSizePx(fontSizePx, style, run.script),
    style,
    run.script,
  ));
}

export function prepareCaptionLayout(
  ctx: CanvasRenderingContext2D,
  text: string,
  canvasW: number,
  styleInput: RenderStyle,
  wordScales?: readonly number[],
): PreparedCaptionLayout {
  const style = resolved(styleInput);
  const scaled = wordScales?.some((scale) => scale !== 1) ? wordScales : undefined;
  const fontSizePx = Math.round(canvasW * style.fontSize);
  const maxWidthPx = canvasW * style.maxLineWidth;
  const fontsReadyForCache = fontsAreReadyForLayoutCache(style, fontSizePx);
  const key = JSON.stringify([
    text,
    canvasW,
    style,
    style.legacyFontHash,
    LEGACY_MAPPING_VERSION,
    fontReadinessEpoch,
    scaled ?? null,
  ]);
  const cached = fontsReadyForCache ? layoutCache.get(key) : undefined;
  if (cached) return cached;
  const words = text.trim().split(/\s+/u).filter(Boolean);
  const wordRunCache = new Map<string, readonly PreparedRun[]>();
  const wordRuns = (word: string, scale = 1) => {
    const cacheKey = `${style.sinhalaSizeScale}:${style.latinSizeScale}:${scale}:${word}`;
    const cachedRuns = wordRunCache.get(cacheKey);
    if (cachedRuns) return cachedRuns;
    const runs = prepareRuns(ctx, word, scale === 1 ? fontSizePx : Math.round(fontSizePx * scale), style);
    wordRunCache.set(cacheKey, runs);
    return runs;
  };
  const preparedWords = words.map((word, wordIndex) => {
    const runs = wordRuns(word, scaled?.[wordIndex] ?? 1);
    return {
      text: word,
      runs,
      width: runs.reduce((sum, run) => sum + run.width, 0),
      fontSizePx: runs.length > 0
        ? Math.max(...runs.map((run) => run.fontSizePx))
        : fontSizePx,
    };
  });
  const lineWords: typeof preparedWords[] = [];
  let currentWords: typeof preparedWords = [];
  let currentWidth = 0;
  const interWordWidth = (
    previous: (typeof preparedWords)[number],
    next: (typeof preparedWords)[number],
  ) => {
    const previousFamily = previous.runs.at(-1)?.family ??
      style.englishFamilyName;
    const nextFamily = next.runs[0]?.family;
    const latinSizePx = scriptFontSizePx(fontSizePx, style, "latin");
    const previousSizePx = previous.runs.at(-1)?.fontSizePx ?? latinSizePx;
    const nextSizePx = next.runs[0]?.fontSizePx ?? latinSizePx;
    return measureRun(ctx, " ", previousFamily, latinSizePx, style) +
      (previous.runs.length > 0 ? previousSizePx * style.letterSpacingEm : 0) +
      (nextFamily === previousFamily ? nextSizePx * style.letterSpacingEm : 0);
  };
  for (const word of preparedWords) {
    const gapWidth = currentWords.length > 0
      ? interWordWidth(currentWords.at(-1)!, word)
      : 0;
    const candidateWidth = currentWidth + gapWidth + word.width;
    if (candidateWidth > maxWidthPx && currentWords.length > 0) {
      lineWords.push(currentWords);
      currentWords = [word];
      currentWidth = word.width;
    } else {
      currentWords = [...currentWords, word];
      currentWidth = candidateWidth;
    }
  }
  if (currentWords.length > 0) lineWords.push(currentWords);
  let tokenIndex = 0;
  const lines = lineWords.map((lineWordEntries) => {
    const line = lineWordEntries.map((word) => word.text).join(" ");
    const runs = prepareRuns(ctx, line, fontSizePx, style);
    const words = lineWordEntries.map((word, index) => {
      const previousFamily = index > 0
        ? lineWordEntries[index - 1].runs.at(-1)?.family
        : undefined;
      const spaceFamily = previousFamily ??
        style.englishFamilyName;
      const prepared = {
        text: word.text,
        tokenIndex: tokenIndex++,
        runs: word.runs,
        width: word.width,
        fontSizePx: word.fontSizePx,
        leadingSpaceWidth: index === 0
          ? 0
          : measureRun(
            ctx,
            " ",
            spaceFamily,
            scriptFontSizePx(fontSizePx, style, "latin"),
            style,
          ),
      };
      return prepared;
    });
    const baseLineFontSizePx = runs.length > 0
      ? Math.max(...runs.map((run) => run.fontSizePx))
      : fontSizePx;
    // With emphasised words the line is as wide as its words and as tall as its biggest one.
    const lineFontSizePx = scaled ? Math.max(baseLineFontSizePx, ...words.map((word) => word.fontSizePx)) : baseLineFontSizePx;
    return {
      runs,
      words,
      width: scaled
        ? words.reduce((sum, word) => sum + word.leadingSpaceWidth + word.width, 0)
        : runs.reduce((sum, run) => sum + run.width, 0),
      fontSizePx: lineFontSizePx,
      heightPx: lineFontSizePx * style.lineHeight,
    };
  });
  const prepared = {
    lines,
    fontSizePx,
    lineHeightPx: fontSizePx * style.lineHeight,
    maxRunFontSizePx: Math.max(
      fontSizePx,
      ...lines.map((line) => line.fontSizePx),
    ),
    maxWidthPx,
  };
  if (fontsReadyForCache) layoutCache.set(key, prepared);
  return prepared;
}

export function selectActiveWordIndex(
  words: readonly RenderWord[] | undefined,
  currentTimeSec: number,
): number | null {
  if (!words) return null;
  const index = words.findIndex((word) =>
    currentTimeSec >= word.start && currentTimeSec < word.end
  );
  return index < 0 ? null : index;
}

export function wordSweepProgress(
  word: RenderWord,
  currentTimeSec: number,
): number {
  if (!Number.isFinite(word.start) || !Number.isFinite(word.end)) return 0;
  if (word.end <= word.start) return currentTimeSec >= word.end ? 1 : 0;
  if (currentTimeSec <= word.start) return 0;
  if (currentTimeSec >= word.end) return 1;
  return (currentTimeSec - word.start) / (word.end - word.start);
}

function highlightMode(highlight: RenderHighlightSettings | undefined) {
  return highlight?.mode ?? (highlight?.enabled ? "active-word" : "off");
}

function sweptWidthAtProgress(
  word: PreparedWord,
  progress: number,
  direction: "ltr" | "rtl",
  letterSpacingEm: number,
  atomic: boolean,
): number {
  if (atomic) return progress >= 0.5 ? word.width : 0;
  const widths = word.runs.flatMap((run) => run.clusters.map((cluster, index) =>
    cluster.width + (index < run.clusters.length - 1 ? run.fontSizePx * letterSpacingEm : 0)));
  const ordered = direction === "rtl" ? [...widths].reverse() : widths;
  const target = word.width * progress;
  let swept = 0;
  for (const width of ordered) {
    if (target + 1e-9 < swept + width / 2) break;
    swept += width;
  }
  return Math.min(word.width, swept);
}

function sweepGradient(
  ctx: CanvasRenderingContext2D,
  color: string,
  left: number,
  right: number,
  direction: "ltr" | "rtl",
  featherPx: number,
): string | CanvasGradient {
  if (featherPx <= 0 || typeof ctx.createLinearGradient !== "function") return color;
  const edge = direction === "ltr" ? right : left;
  const start = direction === "ltr" ? Math.max(left, edge - featherPx) : edge;
  const end = direction === "ltr" ? edge : Math.min(right, edge + featherPx);
  if (end <= start) return color;
  const gradient = ctx.createLinearGradient(start, 0, end, 0);
  if (direction === "ltr") {
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, "rgba(0,0,0,0)");
  } else {
    gradient.addColorStop(0, "rgba(0,0,0,0)");
    gradient.addColorStop(1, color);
  }
  return gradient;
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

export function drawRun(
  ctx: CanvasRenderingContext2D,
  run: PreparedRun,
  x: number,
  y: number,
  style: ReturnType<typeof resolved>,
  stroke = true,
  clusterCount = run.clusters.length,
  shadow = true,
) {
  ctx.font = fontString(style, run.family, run.fontSizePx);
  if (shadow) {
    ctx.shadowBlur = run.fontSizePx * style.shadowBlurEm;
    ctx.shadowOffsetX = run.fontSizePx * style.shadowOffsetXEm;
    ctx.shadowOffsetY = run.fontSizePx * style.shadowOffsetYEm;
  }
  if (stroke) ctx.lineWidth = run.fontSizePx * style.outlineWidthEm;
  let cursor = x;
  for (const cluster of run.clusters.slice(0, clusterCount)) {
    if (stroke && style.outlineWidthEm > 0) ctx.strokeText(cluster.text, cursor, y);
    ctx.fillText(cluster.text, cursor, y);
    cursor += cluster.width + run.fontSizePx * style.letterSpacingEm;
  }
}

export type WordRevealState = Readonly<{
  clusterCounts: readonly number[];
  visibleWidth: number;
  opacity: number;
  riseEm: number;
}>;

function visibleRunWidth(
  run: PreparedRun,
  clusterCount: number,
  letterSpacingEm: number,
): number {
  const clusters = run.clusters.slice(0, clusterCount);
  return clusters.reduce((sum, cluster) => sum + cluster.width, 0) +
    Math.max(0, clusters.length - 1) * run.fontSizePx * letterSpacingEm;
}

export function captionRevealStates(
  layout: PreparedCaptionLayout,
  reveal: CaptionTransitionProgress["reveal"],
  sinhalaRendering: ReturnType<typeof resolved>["sinhalaRendering"],
  sinhalaFamilyName: string,
  letterSpacingEm: number,
): ReadonlyMap<number, WordRevealState> {
  const words = layout.lines.flatMap((line) => line.words);
  const complete = new Map(words.map((word) => [word.tokenIndex, {
    clusterCounts: word.runs.map((run) => run.clusters.length),
    visibleWidth: word.width,
    opacity: 1,
    riseEm: 0,
  }]));
  if (reveal.kind === "none") return complete;
  if (reveal.kind === "word-by-word") {
    return new Map(words.map((word) => {
      const local = getWordRevealProgress(word.tokenIndex, words.length, reveal.progress);
      const eased = 1 - (1 - local) ** 3;
      return [word.tokenIndex, {
        clusterCounts: word.runs.map((run) => local > 0 ? run.clusters.length : 0),
        visibleWidth: local > 0 ? word.width : 0,
        opacity: eased,
        riseEm: TRANSITION_CONSTANTS.wordRevealRiseEm * (1 - eased),
      }];
    }));
  }

  const unitsPerWord = words.map((word) => {
    const hasLegacyFm = sinhalaRendering === "fm-abhaya" &&
      word.runs.some((run) => run.family === sinhalaFamilyName);
    return hasLegacyFm ? 1 : word.runs.reduce((sum, run) => sum + run.clusters.length, 0);
  });
  let remaining = Math.floor(
    unitsPerWord.reduce((sum, count) => sum + count, 0) * reveal.fraction + 1e-9,
  );
  return new Map(words.map((word) => {
    const hasLegacyFm = sinhalaRendering === "fm-abhaya" &&
      word.runs.some((run) => run.family === sinhalaFamilyName);
    if (hasLegacyFm) {
      const shown = remaining >= 1;
      if (shown) remaining -= 1;
      return [word.tokenIndex, {
        clusterCounts: word.runs.map((run) => shown ? run.clusters.length : 0),
        visibleWidth: shown ? word.width : 0,
        opacity: 1,
        riseEm: 0,
      }];
    }
    const clusterCounts = word.runs.map((run) => {
      const shown = Math.min(run.clusters.length, Math.max(0, remaining));
      remaining -= shown;
      return shown;
    });
    const visibleWidth = word.runs.reduce((sum, run, runIndex) => sum +
      visibleRunWidth(run, clusterCounts[runIndex], letterSpacingEm), 0);
    return [word.tokenIndex, { clusterCounts, visibleWidth, opacity: 1, riseEm: 0 }];
  }));
}

function lineGradient(
  ctx: CanvasRenderingContext2D,
  style: ReturnType<typeof resolved>,
  x: number,
  y: number,
  width: number,
  height: number,
): string | CanvasGradient {
  if (style.textFill.mode !== "linear-gradient" ||
    typeof ctx.createLinearGradient !== "function") return style.fillColor;
  const radians = style.textFill.angleDeg * Math.PI / 180;
  const half = Math.abs(Math.cos(radians)) * width / 2 +
    Math.abs(Math.sin(radians)) * height / 2;
  const centerX = x + width / 2;
  const centerY = y;
  const gradient = ctx.createLinearGradient(
    centerX - Math.cos(radians) * half,
    centerY - Math.sin(radians) * half,
    centerX + Math.cos(radians) * half,
    centerY + Math.sin(radians) * half,
  );
  style.textFill.stops.forEach((color, index) => {
    gradient.addColorStop(index / (style.textFill.stops.length - 1), color);
  });
  return gradient;
}

/**
 * Draws one frame. Captions on different layers are drawn one layer after another, back
 * to front, each showing its own current caption. With no layers it is one pass.
 */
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
  options: PaintFrameOptions = {},
): PaintFrameResult {
  const design = options.design;
  let base = captions;
  let front: Piece[] = [];
  let passOptions = options;
  // With no picture there is nobody to go behind.
  const video = (options.backdrop?.kind ?? "video") === "video";
  let pieces: Piece[] = [];
  if (design && design.rules.length > 0) {
    const scene = splitScene(design.rules, captions, design.heads);
    base = scene.base;
    pieces = activePieces(scene.pieces, currentTimeSec);
    front = pieces;
  }
  let sunkPlacement: PaintFrameResult["captionPlacement"] = null;
  const depths = design?.depths;
  if (design && video && (design.rules.length > 0 || depths)) {
    const pieceStep = (piece: Piece) => pieceDepth(piece, currentTimeSec, Boolean(options.settled), depths);
    const cueStep = (caption: RenderCaption): Step => (caption.cueId && depths?.[caption.cueId]) || "front";
    front = pieces.filter((piece) => pieceStep(piece) === "front");
    const usual = base;
    const now = (caption: RenderCaption) => currentTimeSec >= caption.s && currentTimeSec < caption.e;
    const sunk = usual.filter((caption) => cueStep(caption) !== "front");
    base = usual.filter((caption) => cueStep(caption) === "front");
    passOptions = { ...options, under: {
      captions,
      // The picture is laid out for the caption on screen, wherever that caption is drawn.
      style: sunk.find(now)?.style,
      has: (step) => pieces.some((piece) => pieceStep(piece) === step) || sunk.some((caption) => cueStep(caption) === step && now(caption)),
      paint: (step) => {
        if (step === "front") return;
        for (const piece of pieces) if (pieceStep(piece) === step) paintPiece(ctx, canvasW, canvasH, currentTimeSec, piece, globalStyle, design, options);
        // One on each caption layer, back to front.
        for (const caption of sunk) if (cueStep(caption) === step && now(caption)) {
          const drawn = paintFramePass(ctx, videoSrc, canvasW, canvasH, currentTimeSec, [caption], globalStyle, sourceW, sourceH, { ...options, overlay: true });
          sunkPlacement ??= drawn.captionPlacement;
        }
      },
    } };
  }
  const placed = (result: PaintFrameResult): PaintFrameResult => (result.captionPlacement ? result : { captionPlacement: sunkPlacement });
  const extras = () => {
    if (!design) return;
    for (const piece of front) paintPiece(ctx, canvasW, canvasH, currentTimeSec, piece, globalStyle, design, options);
    // While a big title sits at the top, the top badges move below it.
    const titled = design.behind.some((title) => captions.some((caption) => caption.cueId === title.cueId && currentTimeSec >= caption.s && currentTimeSec < caption.e));
    if (design.badges.length > 0) {
      const badges = paintBadges(ctx, canvasW, canvasH, design.badges, currentTimeSec, globalStyle, options.reducedMotion || options.settled, titled ? 0.24 : 0.07, design.badgeColor ?? design.brand?.copper);
      for (const badge of badges) options.hits?.push({ kind: "badge", ...badge, rotation: 0 });
    }
    if (design.progress) paintProgressBar(ctx, canvasW, canvasH, currentTimeSec, options.durationSec ?? 0, design.barColor ?? design.brand?.copper);
  };
  if (!base.some((caption) => caption.layer !== undefined)) {
    const single = paintFramePass(ctx, videoSrc, canvasW, canvasH, currentTimeSec, base, globalStyle, sourceW, sourceH, passOptions);
    extras();
    return placed(single);
  }
  const order: number[] = [];
  for (const caption of base) {
    const layer = caption.layer ?? 0;
    if (!order.includes(layer)) order.push(layer);
  }
  let result: PaintFrameResult = { captionPlacement: null };
  order.forEach((layer, pass) => {
    const group = base.filter((caption) => (caption.layer ?? 0) === layer);
    const passResult = paintFramePass(ctx, videoSrc, canvasW, canvasH, currentTimeSec, group, globalStyle, sourceW, sourceH,
      pass === 0 ? passOptions : { ...options, overlay: true });
    if (!result.captionPlacement && passResult.captionPlacement) result = passResult;
  });
  extras();
  return placed(result);
}

function paintFramePass(
  ctx: CanvasRenderingContext2D,
  videoSrc: CanvasImageSource,
  canvasW: number,
  canvasH: number,
  currentTimeSec: number,
  captions: RenderCaption[],
  globalStyle: RenderStyle,
  sourceW: number,
  sourceH: number,
  options: PaintFrameOptions = {},
): PaintFrameResult {
  const backdrop = options.backdrop ?? { kind: "video" as const };
  if (options.overlay) {
    // Later layers only add captions to the picture already drawn.
  } else if (backdrop.kind === "transparent") {
    ctx.clearRect(0, 0, canvasW, canvasH);
  } else {
    ctx.fillStyle = backdrop.kind === "key" ? backdrop.color : "black";
    ctx.fillRect(0, 0, canvasW, canvasH);
  }
  const activeCaption = captions.find((caption) =>
    currentTimeSec >= caption.s && currentTimeSec < caption.e
  );
  const styleInput = activeCaption?.style ?? options.under?.style ?? globalStyle;
  const barHeight = styleInput.lay === "bar" || styleInput.lay === "above"
    ? canvasH * styleInput.bar
    : 0;
  const scale = Math.min(canvasW / sourceW, (canvasH - barHeight) / sourceH);
  const dw = sourceW * scale;
  const dh = sourceH * scale;
  const videoY = styleInput.lay === "above"
    ? barHeight
    : styleInput.lay === "bar" ? 0 : (canvasH - dh) / 2;
  if (backdrop.kind === "video" && !options.overlay) {
    drawPicture(ctx, videoSrc, { x: (canvasW - dw) / 2, y: videoY, w: dw, h: dh }, canvasW, canvasH, currentTimeSec, captions, styleInput, options);
  }
  if (!activeCaption?.t) return { captionPlacement: null };

  const style = resolved(styleInput);
  const layout = prepareCaptionLayout(ctx, activeCaption.t, canvasW, styleInput, activeCaption.emphasis?.scales);
  const currentHighlightMode = highlightMode(activeCaption.highlight);
  const activeWordIndex = currentHighlightMode === "active-word"
    ? selectActiveWordIndex(activeCaption.words, currentTimeSec)
    : null;
  const highlightBox = currentHighlightMode === "active-word"
    ? activeCaption.highlight?.activeWordBox
    : undefined;
  const requestedY = styleInput.lay === "bar"
    ? canvasH - barHeight / 2
    : styleInput.lay === "above"
      ? barHeight / 2
      : (styleInput.placement?.y ?? styleInput.yPosition ?? 0.72) * canvasH;
  const widest = Math.max(0, ...layout.lines.map((line) => line.width));
  const contentHeight = layout.lines.reduce(
    (sum, line) => sum + line.heightPx,
    0,
  );
  const maxRunFontSizePx = Math.max(
    layout.fontSizePx,
    ...layout.lines.map((line) => line.fontSizePx),
  );
  const activeWord = activeWordIndex === null
    ? undefined
    : layout.lines.flatMap((line) => line.words)
      .find((word) => word.tokenIndex === activeWordIndex);
  const backgroundPadX = style.background.mode !== "none"
    ? maxRunFontSizePx * style.background.paddingEm
    : 0;
  const backgroundPadY = style.background.mode !== "none" ? backgroundPadX * 0.55 : 0;
  const highlightPad = activeWord && highlightBox?.enabled
    ? activeWord.fontSizePx * highlightBox.paddingEm
    : 0;
  const padX = Math.max(backgroundPadX, highlightPad);
  const padY = Math.max(backgroundPadY, highlightPad);
  const placement = placeCaptionBox(canvasW, canvasH, {
    contentWidth: widest,
    contentHeight,
    backgroundPaddingX: padX,
    backgroundPaddingY: padY,
    outlineWidth: maxRunFontSizePx * style.outlineWidthEm,
    shadowBlur: maxRunFontSizePx * Math.max(
      style.shadowBlurEm,
      style.glow.blurEm * style.glow.strength,
    ),
    shadowOffsetX: maxRunFontSizePx * style.shadowOffsetXEm,
    shadowOffsetY: maxRunFontSizePx * style.shadowOffsetYEm,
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
  const y0 = centerY - contentHeight / 2;
  const left = placement.centerX - widest / 2;
  const transitionInput = {
    cueStartMs: activeCaption.s * 1_000,
    currentTimeMs: currentTimeSec * 1_000,
    cueDurationMs: (activeCaption.e - activeCaption.s) * 1_000,
    transition: activeCaption.transition ?? DEFAULT_CAPTION_TRANSITION,
    reducedMotion: options.reducedMotion,
    cueId: activeCaption.cueId,
  };
  let transition = getCaptionTransitionProgress({
    ...transitionInput,
    blurSupported: true,
  });
  if (transition.blurEm > 0 && !isCanvasFilterSupported(ctx)) {
    transition = getCaptionTransitionProgress({
      ...transitionInput,
      blurSupported: false,
    });
  }
  const motion = getCaptionMotion({
    cueStartMs: transitionInput.cueStartMs,
    cueEndMs: activeCaption.e * 1_000,
    currentTimeMs: transitionInput.currentTimeMs,
    exit: options.motion?.exit ?? DEFAULT_EXIT,
    loop: options.motion?.loop ?? DEFAULT_LOOP,
    reducedMotion: options.reducedMotion,
  });
  if (options.design && restylesCaptions(options.design)) {
    const drawn = paintDesignCaption({ ctx, canvasW, canvasH, time: currentTimeSec, caption: activeCaption, style: styleInput, design: options.design, motion, reducedMotion: options.reducedMotion, settled: options.settled });
    return { captionPlacement: drawn ? { ...placement, ...drawn, outsideSafeZone: false, snapped: false } : null };
  }
  const wantedBlurEm = Math.max(transition.blurEm, motion.blurEm);
  const blurEm = wantedBlurEm > 0 && isCanvasFilterSupported(ctx) ? wantedBlurEm : 0;
  const revealStates = captionRevealStates(
    layout,
    transition.reveal,
    style.sinhalaRendering,
    style.sinhalaFamilyName,
    style.letterSpacingEm,
  );

  // The video frame has already been drawn. This saved transform wraps only
  // caption graphics: background, outline, shadow, text, and active highlight.
  ctx.save();
  ctx.globalAlpha = transition.opacity * style.captionOpacity * motion.opacity;
  if (blurEm > 0) {
    ctx.filter = `blur(${blurEm * maxRunFontSizePx}px)`;
  }
  if (style.rotationDeg !== 0) {
    // Tilt the whole block first, so the entrance animation plays inside the tilted frame.
    ctx.translate(placement.centerX, placement.centerY);
    ctx.rotate((style.rotationDeg * Math.PI) / 180);
    ctx.translate(-placement.centerX, -placement.centerY);
  }
  ctx.translate(
    (transition.translation.xEm + motion.xEm) * maxRunFontSizePx,
    (transition.translation.yEm + motion.yEm) * maxRunFontSizePx,
  );
  const transitionPivotX = placement.centerX;
  const transitionPivotY = transition.pivot === "top-center"
    ? placement.bounds.top
    : placement.centerY;
  ctx.translate(transitionPivotX, transitionPivotY);
  if (transition.rotationRad + motion.rotationRad !== 0) ctx.rotate(transition.rotationRad + motion.rotationRad);
  ctx.scale(transition.scale * motion.scale, transition.scale * motion.scale);
  ctx.translate(-transitionPivotX, -transitionPivotY);

  if (style.background.mode !== "none") {
    ctx.save();
    ctx.globalAlpha *= style.background.opacity;
    ctx.fillStyle = style.background.color;
    ctx.beginPath();
    const radius = style.background.mode === "pill"
      ? maxRunFontSizePx * style.background.radiusEm
      : 0;
    if (radius > 0 && typeof ctx.roundRect === "function") {
      ctx.roundRect(
        left - backgroundPadX,
        y0 - backgroundPadY,
        widest + backgroundPadX * 2,
        contentHeight + backgroundPadY * 2,
        radius,
      );
    } else {
      ctx.rect(left - backgroundPadX, y0 - backgroundPadY, widest + backgroundPadX * 2, contentHeight + backgroundPadY * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = maxRunFontSizePx * style.outlineWidthEm;
  ctx.strokeStyle = style.outlineColor;
  ctx.fillStyle = style.fillColor;
  ctx.shadowColor = style.shadowColor;
  ctx.shadowBlur = maxRunFontSizePx * style.shadowBlurEm;
  ctx.shadowOffsetX = maxRunFontSizePx * style.shadowOffsetXEm;
  ctx.shadowOffsetY = maxRunFontSizePx * style.shadowOffsetYEm;
  const sweepProgresses = currentHighlightMode === "sweep" && activeCaption.words
    ? activeCaption.words.map((word) => options.reducedMotion
      ? 1
      : wordSweepProgress(word, currentTimeSec))
    : [];
  const sweepInProgressIndex = sweepProgresses.findIndex((value) => value > 0 && value < 1);
  let lineTop = y0;
  layout.lines.forEach((line) => {
    const lineHeightPx = line.heightPx;
    const lineCenter = lineTop + lineHeightPx / 2;
    const mixedSizes = line.runs.some((run) => run.fontSizePx !== line.fontSizePx);
    ctx.textBaseline = mixedSizes ? "alphabetic" : "middle";
    const baselineY = mixedSizes
      ? lineCenter + line.fontSizePx * SCRIPT_BASELINE_OFFSET_EM
      : lineCenter;
    let x = style.alignment === "center"
      ? placement.centerX - line.width / 2
      : style.alignment === "right"
        ? left + widest - line.width
        : left;
    const gradient = lineGradient(ctx, style, x, lineCenter, line.width, lineHeightPx);
    for (const word of line.words) {
      x += word.leadingSpaceWidth;
      const reveal = revealStates.get(word.tokenIndex)!;
      const drawY = baselineY + reveal.riseEm * word.fontSizePx;
      if (reveal.visibleWidth <= 0 || reveal.opacity <= 0) {
        x += word.width;
        continue;
      }
      ctx.save();
      ctx.globalAlpha *= reveal.opacity;
      const active = word.tokenIndex === activeWordIndex;
      const sweepProgress = sweepProgresses[word.tokenIndex] ?? 0;
      const sweepSettings = activeCaption.highlight;
      const fullySwept = currentHighlightMode === "sweep" && sweepProgress >= 1 &&
        (options.reducedMotion || sweepSettings?.keepFilled !== false);
      if (active && highlightBox?.enabled) {
        ctx.save();
        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.globalAlpha *= highlightBox.opacity;
        ctx.fillStyle = highlightBox.fillColor;
        ctx.beginPath();
        const boxX = x - highlightPad;
        const boxY = lineTop - highlightPad;
        const boxWidth = reveal.visibleWidth + highlightPad * 2;
        const boxHeight = lineHeightPx + highlightPad * 2;
        const radius = word.fontSizePx * highlightBox.radiusEm;
        if (radius > 0 && typeof ctx.roundRect === "function") {
          ctx.roundRect(boxX, boxY, boxWidth, boxHeight, radius);
        } else {
          ctx.rect(boxX, boxY, boxWidth, boxHeight);
        }
        ctx.fill();
        ctx.restore();
      }
      const activeColor = active
        ? highlightBox?.enabled
          ? highlightBox.textColor
          : activeCaption.highlight?.activeWordTextColor ?? style.fillColor
        : null;
      const baseColor = currentHighlightMode === "sweep"
        ? sweepSettings?.baseColor ?? null
        : null;
      const emphasisColor = activeCaption.emphasis?.colors[word.tokenIndex] ?? null;
      const normalWordColor = fullySwept
        ? sweepSettings?.sweptColor ?? style.fillColor
        : activeColor ?? emphasisColor ?? baseColor;
      if (style.glow.strength > 0 && style.glow.blurEm > 0) {
        ctx.save();
        ctx.globalAlpha *= style.glow.strength;
        ctx.shadowColor = style.glow.color;
        ctx.shadowBlur = word.fontSizePx * style.glow.blurEm;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = style.glow.color;
        let glowX = x;
        for (const [runIndex, run] of word.runs.entries()) {
          drawRun(ctx, run, glowX, drawY, style, false, reveal.clusterCounts[runIndex], false);
          glowX += run.width;
        }
        ctx.restore();
      }
      let drawX = x;
      for (const [runIndex, run] of word.runs.entries()) {
        ctx.fillStyle = normalWordColor ??
          (word.tokenIndex === 0 ? style.firstWordAccentColor : null) ??
          (run.script === "sinhala" ? style.sinhalaFillColor : style.englishFillColor) ??
          gradient;
        drawRun(ctx, run, drawX, drawY, style, true, reveal.clusterCounts[runIndex]);
        drawX += run.width;
      }
      if (
        currentHighlightMode === "sweep" &&
        word.tokenIndex === sweepInProgressIndex &&
        sweepProgress > 0 && sweepProgress < 1
      ) {
        const direction = sweepSettings?.direction ?? "ltr";
        const atomic = style.sinhalaRendering === "fm-abhaya" &&
          word.runs.some((run) => run.family === style.sinhalaFamilyName);
        const sweptWidth = sweptWidthAtProgress(
          word,
          sweepProgress,
          direction,
          style.letterSpacingEm,
          atomic,
        );
        const visibleSweepWidth = Math.min(sweptWidth, reveal.visibleWidth);
        if (visibleSweepWidth > 0 && typeof ctx.clip === "function") {
          const clipLeft = direction === "rtl"
            ? x + word.width - visibleSweepWidth
            : x;
          const clipRight = direction === "rtl"
            ? x + word.width
            : x + visibleSweepWidth;
          ctx.save();
          ctx.shadowColor = "transparent";
          ctx.shadowBlur = 0;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          ctx.beginPath();
          ctx.rect(clipLeft, lineTop, clipRight - clipLeft, lineHeightPx);
          ctx.clip();
          ctx.fillStyle = sweepGradient(
            ctx,
            sweepSettings?.sweptColor ?? style.fillColor,
            clipLeft,
            clipRight,
            direction,
            (sweepSettings?.featherEm ?? 0) * word.fontSizePx,
          );
          let sweepX = x;
          for (const [runIndex, run] of word.runs.entries()) {
            drawRun(ctx, run, sweepX, drawY, style, false, reveal.clusterCounts[runIndex], false);
            sweepX += run.width;
          }
          ctx.restore();
        }
      }
      ctx.restore();
      x += word.width;
    }
    lineTop += lineHeightPx;
  });
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.restore();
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
