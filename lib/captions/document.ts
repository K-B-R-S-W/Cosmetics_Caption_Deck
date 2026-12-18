import { isImportedFontId } from "../userFonts/types";
import type { RenderCaption, RenderStyle } from "@/lib/renderer/canvasRenderer";
import { resolveTranscribedWords, type TranscribedTiming } from "@/lib/transcription/wordTiming";
import {
  DEFAULT_WORD_TIMING,
  isValidWordTiming,
  mapWordTimes,
  normalizeWordTiming,
  type CaptionWordTiming,
} from "./wordTiming";
import {
  DEFAULT_CAPTION_TRANSITION,
  isCaptionTransition,
  type CaptionTransition,
} from "./transitions";
import { alignmentWordId } from "@/lib/aligner/snapshot";
import {
  ENGLISH_FONT_INVENTORY,
  LEGACY_FONT_INVENTORY,
  SINHALA_FONT_INVENTORY,
  isEnglishFontId,
  isSinhalaFontId,
  type CaptionFontId,
} from "@/lib/fonts/fontInventory";

export const PROJECT_DOCUMENT_VERSION = 17 as const;
export const MINIMUM_CUE_DURATION_MS = 300;

export type { CaptionTransition } from "./transitions";

export type TimedWord = {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  timingSource: "approximate" | "provider" | "aligned" | "manual";
};

export type CaptionCue = {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  words: TimedWord[];
  originalTiming?: Readonly<{ startMs: number; endMs: number }>;
  sourceSentenceId?: string;
  styleOverrideId?: string;
  styleOverride?: Partial<CaptionGlobalStyle>;
  highlightOverride?: CaptionHighlightSettings;
  wordTimingOverride?: CaptionWordTiming;
  transitionOverride?: CaptionTransition;
  positionOverride?: CaptionPosition;
  legacyImportSource?: Readonly<{
    fontId: "fm-abhaya";
    mappingVersion: number;
  }>;
};

// Noto Sans Sinhala remains accepted here for strict compatibility with templates
// and v9 documents whose single font setting covered both scripts. The v10 picker
// presents Inter as the effective English choice and stores separate script fonts.
export const CAPTION_FONT_FAMILIES = [
  ...ENGLISH_FONT_INVENTORY.map((font) => font.id),
  "noto-sans-sinhala",
];
export const CAPTION_SINHALA_FONT_FAMILIES = [
  ...SINHALA_FONT_INVENTORY.map((font) => font.id),
  ...LEGACY_FONT_INVENTORY.map((font) => font.id),
];
export type CaptionFontFamily = CaptionFontId;
export const CAPTION_FONT_WEIGHTS = [400, 700] as const;
export type CaptionFontWeight = typeof CAPTION_FONT_WEIGHTS[number];
export const SINHALA_RENDERING_MODES = ["unicode", "fm-abhaya"] as const;
export type SinhalaRenderingMode = typeof SINHALA_RENDERING_MODES[number];

export type CaptionBackgroundStyle = Readonly<{
  mode: "none" | "box" | "pill";
  color: string;
  opacity: number;
  paddingEm: number;
  radiusEm: number;
}>;

export type CaptionTextFill = Readonly<{
  mode: "solid" | "linear-gradient";
  stops: readonly [string, string] | readonly [string, string, string];
  angleDeg: number;
}>;

export const CAPTION_SHADOW_PRESETS = [
  "none", "soft", "default", "strong", "darker", "wide-blur", "custom",
] as const;
export type CaptionShadowPreset = typeof CAPTION_SHADOW_PRESETS[number];

export const CAPTION_SHADOW_PRESET_VALUES = {
  none: { color: "rgba(0,0,0,0)", blurEm: 0, offsetXEm: 0, offsetYEm: 0 },
  soft: { color: "rgba(0,0,0,0.38)", blurEm: 0.12, offsetXEm: 0, offsetYEm: 0.04 },
  default: { color: "rgba(0,0,0,0.55)", blurEm: 0.15, offsetXEm: 0, offsetYEm: 0 },
  strong: { color: "rgba(0,0,0,0.78)", blurEm: 0.22, offsetXEm: 0.04, offsetYEm: 0.08 },
  darker: { color: "rgba(0,0,0,0.9)", blurEm: 0.14, offsetXEm: 0.04, offsetYEm: 0.08 },
  "wide-blur": { color: "rgba(0,0,0,0.64)", blurEm: 0.38, offsetXEm: 0, offsetYEm: 0.06 },
} as const;

export function styleWithShadowPreset(
  style: CaptionGlobalStyle,
  preset: Exclude<CaptionShadowPreset, "custom">,
): CaptionGlobalStyle {
  const value = CAPTION_SHADOW_PRESET_VALUES[preset];
  return {
    ...style,
    shadowPreset: preset,
    shadowColor: value.color,
    shadowBlurEm: value.blurEm,
    shadowOffsetXEm: value.offsetXEm,
    shadowOffsetYEm: value.offsetYEm,
  };
}

export type CaptionGlowStyle = Readonly<{
  color: string;
  blurEm: number;
  strength: number;
}>;

export type CaptionGlobalStyle = Omit<RenderStyle, "yPosition" | "placement"> & Readonly<{
  fontFamily: CaptionFontFamily;
  sinhalaFontFamily: CaptionFontFamily;
  sinhalaRendering: SinhalaRenderingMode;
  fontSize: number;
  fontWeight: CaptionFontWeight;
  italic: boolean;
  letterSpacingEm: number;
  lineHeight: number;
  alignment: "left" | "center" | "right";
  fillColor: string;
  textFill: CaptionTextFill;
  sinhalaFillColor: string | null;
  englishFillColor: string | null;
  firstWordAccentColor: string | null;
  outlineColor: string;
  outlineWidthEm: number;
  shadowColor: string;
  shadowBlurEm: number;
  shadowOffsetXEm: number;
  shadowOffsetYEm: number;
  shadowPreset: CaptionShadowPreset;
  glow: CaptionGlowStyle;
  background: CaptionBackgroundStyle;
  maxLineWidth: number;
  sinhalaSizeScale?: number;
  latinSizeScale?: number;
  rotationDeg?: number;
  opacity?: number;
}>;

export type CaptionPosition = {
  x: number;
  y: number;
  clampToFrame: boolean;
  snapToSafeZone: boolean;
};

export type RegroupMode = "auto" | 2 | 3 | 4 | 5;

export type ActiveWordBoxStyle = Readonly<{
  enabled: boolean;
  fillColor: string;
  textColor: string;
  opacity: number;
  paddingEm: number;
  radiusEm: number;
}>;

export type CaptionHighlightSettings = Readonly<{
  mode: "off" | "active-word" | "sweep";
  activeWordTextColor: string;
  activeWordBox: ActiveWordBoxStyle;
  sweptColor: string;
  baseColor: string | null;
  direction: "ltr" | "rtl";
  keepFilled: boolean;
  featherEm: number;
}>;

export type LegacyCaptionHighlightSettings = Readonly<{
  enabled: boolean;
  activeWordTextColor: string;
  activeWordBox: ActiveWordBoxStyle;
}>;

export const CAPTION_HIGHLIGHT_COLORS = {
  copper: ["#", "BA8152"].join(""),
  white: ["#", "FFFFFF"].join(""),
  green: ["#", "2F7A4A"].join(""),
  orange: ["#", "E3B15C"].join(""),
  cyan: ["#", "2C6A94"].join(""),
  gold: ["#", "DCAF86"].join(""),
  black: ["#", "000000"].join(""),
} as const;

export const DEFAULT_HIGHLIGHT_SETTINGS: CaptionHighlightSettings = {
  mode: "active-word",
  activeWordTextColor: CAPTION_HIGHLIGHT_COLORS.copper,
  activeWordBox: {
    enabled: false,
    fillColor: CAPTION_HIGHLIGHT_COLORS.copper,
    textColor: CAPTION_HIGHLIGHT_COLORS.black,
    opacity: 0.85,
    paddingEm: 0.25,
    radiusEm: 0.2,
  },
  sweptColor: CAPTION_HIGHLIGHT_COLORS.copper,
  baseColor: null,
  direction: "ltr",
  keepFilled: true,
  featherEm: 0,
};

export const DEFAULT_CAPTION_POSITION: CaptionPosition = {
  x: 0.5,
  y: 0.72,
  clampToFrame: true,
  snapToSafeZone: false,
};

export type ProjectDocument = {
  /** Persisted as 17 unless a v18 field is present; see persistedProjection. */
  version: typeof PROJECT_DOCUMENT_VERSION | 18;
  cues: CaptionCue[];
  globalStyle: CaptionGlobalStyle;
  position: CaptionPosition;
  highlight: CaptionHighlightSettings;
  wordTiming: CaptionWordTiming;
  transition: CaptionTransition;
  wordGrouping: RegroupMode | null;
  safeZone: boolean;
  selectedCueId: string | null;
  timelineZoom: number;
  // v18 fields. Containers only until the feature that owns each one lands.
  layers?: readonly Readonly<Record<string, unknown>>[];
  grade?: Readonly<Record<string, unknown>>;
  smartStyle?: Readonly<Record<string, unknown>>;
  loopAnimation?: Readonly<Record<string, unknown>>;
  exitAnimation?: Readonly<Record<string, unknown>>;
};

export const DEFAULT_GLOBAL_STYLE: CaptionGlobalStyle = {
  lay: "over",
  fs: 0.055,
  fc: "#ffffff",
  sc: "#000000",
  sw: 0.18,
  bold: true,
  bar: 0.22,
  pill: false,
  fontFamily: "inter",
  sinhalaFontFamily: "noto-sans-sinhala",
  sinhalaRendering: "unicode",
  fontSize: 0.055,
  fontWeight: 700,
  italic: false,
  letterSpacingEm: 0,
  lineHeight: 1.35,
  alignment: "center",
  fillColor: "#ffffff",
  textFill: {
    mode: "solid",
    stops: ["#ffffff", "#ffffff"],
    angleDeg: 0,
  },
  sinhalaFillColor: null,
  englishFillColor: null,
  firstWordAccentColor: null,
  outlineColor: "#000000",
  outlineWidthEm: 0.18,
  shadowColor: "rgba(0,0,0,0.55)",
  shadowBlurEm: 0.15,
  shadowOffsetXEm: 0,
  shadowOffsetYEm: 0,
  shadowPreset: "default",
  glow: {
    color: "#ffffff",
    blurEm: 0,
    strength: 0,
  },
  background: {
    mode: "none",
    color: "#000000",
    opacity: 0.65,
    paddingEm: 0.45,
    radiusEm: 0.25,
  },
  maxLineWidth: 0.9,
};

type LegacyCaptionGlobalStyleV9 = Omit<CaptionGlobalStyle, "sinhalaFontFamily">;

type LegacyCaptionCueV16 = Omit<CaptionCue, "wordTimingOverride">;

export type LegacyProjectDocumentV16 = Omit<ProjectDocument, "version" | "cues" | "wordTiming"> & {
  version: 16;
  cues: LegacyCaptionCueV16[];
};

type LegacyCaptionCueV15 = Omit<LegacyCaptionCueV16, "originalTiming">;

export type LegacyProjectDocumentV15 = Omit<LegacyProjectDocumentV16, "version" | "cues"> & {
  version: 15;
  cues: LegacyCaptionCueV15[];
};

type LegacyCaptionCueV14 = Omit<LegacyCaptionCueV15, "highlightOverride">;

export type LegacyProjectDocumentV14 = Omit<ProjectDocument, "version" | "cues"> & {
  version: 14;
  cues: LegacyCaptionCueV14[];
};

export type LegacyProjectDocumentV13 = Omit<LegacyProjectDocumentV14, "version" | "highlight"> & {
  version: 13;
  highlight: LegacyCaptionHighlightSettings;
};

export type LegacyProjectDocumentV12 = Omit<LegacyProjectDocumentV13, "version"> & {
  version: 12;
};

export type LegacyProjectDocumentV10 = Omit<LegacyProjectDocumentV13, "version"> & {
  version: 10;
};

export type LegacyProjectDocumentV11 = Omit<LegacyProjectDocumentV13, "version"> & {
  version: 11;
};

type LegacyCaptionCueV9 = Omit<CaptionCue, "styleOverride"> & {
  styleOverride?: Partial<LegacyCaptionGlobalStyleV9>;
};

export type LegacyProjectDocumentV9 = Omit<LegacyProjectDocumentV13,
  "version" | "globalStyle" | "cues"> & {
  version: 9;
  globalStyle: LegacyCaptionGlobalStyleV9;
  cues: LegacyCaptionCueV9[];
};

type LegacyCaptionGlobalStyleV8 = Omit<LegacyCaptionGlobalStyleV9,
  "textFill" | "sinhalaFillColor" | "englishFillColor" |
  "firstWordAccentColor" | "shadowPreset" | "glow">;

type LegacyCaptionCueV8 = Omit<CaptionCue, "styleOverride"> & {
  styleOverride?: Partial<LegacyCaptionGlobalStyleV8>;
};

export type LegacyProjectDocumentV8 = Omit<LegacyProjectDocumentV13,
  "version" | "globalStyle" | "cues"> & {
  version: 8;
  globalStyle: LegacyCaptionGlobalStyleV8;
  cues: LegacyCaptionCueV8[];
};

export type LegacyProjectDocumentV7 = Omit<LegacyProjectDocumentV8, "version"> & {
  version: 7;
};

export type LegacyProjectDocumentV6 = Omit<LegacyProjectDocumentV7, "version" | "globalStyle"> & {
  version: 6;
  globalStyle: Omit<LegacyCaptionGlobalStyleV8, "sinhalaRendering">;
};

export type LegacyProjectDocumentV5 = Omit<LegacyProjectDocumentV6, "version" | "wordGrouping"> & {
  version: 5;
};

export type LegacyProjectDocumentV4 = Omit<LegacyProjectDocumentV5, "version" | "transition"> & {
  version: 4;
};

export type LegacyProjectDocumentV3 = Omit<LegacyProjectDocumentV4, "version" | "highlight"> & {
  version: 3;
};

export type LegacyProjectDocumentV2 = Omit<LegacyProjectDocumentV3, "version" | "position"> & {
  version: 2;
  position: Pick<CaptionPosition, "x" | "y">;
};

export type LegacyProjectDocumentV1 = Omit<LegacyProjectDocumentV2, "version" | "globalStyle"> & {
  version: 1;
  globalStyle: Omit<RenderStyle, "yPosition">;
};

export function migrateProjectDocument(
  input: ProjectDocument | LegacyProjectDocumentV3 | LegacyProjectDocumentV2 |
    LegacyProjectDocumentV1 | LegacyProjectDocumentV4 | LegacyProjectDocumentV5 |
    LegacyProjectDocumentV6 | LegacyProjectDocumentV7 | LegacyProjectDocumentV8 |
    LegacyProjectDocumentV9 | LegacyProjectDocumentV10 | LegacyProjectDocumentV11 |
    LegacyProjectDocumentV12 | LegacyProjectDocumentV13 | LegacyProjectDocumentV14 |
    LegacyProjectDocumentV15 | LegacyProjectDocumentV16,
): ProjectDocument {
  if (input.version === PROJECT_DOCUMENT_VERSION || input.version === 18) return input;
  const legacyStyle = input.version === 1
    ? migrateLegacyStyle(input.globalStyle)
    : { sinhalaRendering: "unicode" as const, ...input.globalStyle };
  const globalStyle = migrateStage2dFonts(migrateStyleEngine(legacyStyle));
  const highlight = "highlight" in input
    ? migrateHighlight(input.highlight)
    : DEFAULT_HIGHLIGHT_SETTINGS;
  const transition = "transition" in input
    ? input.transition
    : DEFAULT_CAPTION_TRANSITION;
  return {
    ...input,
    version: PROJECT_DOCUMENT_VERSION,
    globalStyle,
    cues: input.cues.map((cue) => ({
      ...cue,
      styleOverride: cue.styleOverride ? { ...cue.styleOverride } : undefined,
      wordTimingOverride: "wordTimingOverride" in cue && cue.wordTimingOverride
        ? normalizeWordTiming(cue.wordTimingOverride)
        : undefined,
    })),
    position: { ...DEFAULT_CAPTION_POSITION, ...input.position },
    highlight: {
      ...highlight,
      activeWordBox: {
        ...highlight.activeWordBox,
      },
    },
    transition: { ...transition },
    wordTiming: "wordTiming" in input
      ? normalizeWordTiming(input.wordTiming)
      : { ...DEFAULT_WORD_TIMING },
    wordGrouping: "wordGrouping" in input ? input.wordGrouping : null,
  };
}

function migrateHighlight(
  highlight: CaptionHighlightSettings | LegacyCaptionHighlightSettings,
): CaptionHighlightSettings {
  return "mode" in highlight
    ? {
        ...DEFAULT_HIGHLIGHT_SETTINGS,
        ...highlight,
        activeWordBox: { ...highlight.activeWordBox },
      }
    : {
        ...DEFAULT_HIGHLIGHT_SETTINGS,
        mode: highlight.enabled ? "active-word" : "off",
        activeWordTextColor: highlight.activeWordTextColor,
        activeWordBox: { ...highlight.activeWordBox },
      };
}

function migrateStyleEngine(
  style: LegacyCaptionGlobalStyleV8 | LegacyCaptionGlobalStyleV9 | CaptionGlobalStyle,
): LegacyCaptionGlobalStyleV9 | CaptionGlobalStyle {
  if ("textFill" in style) return style;
  return {
    ...style,
    textFill: { mode: "solid", stops: [style.fillColor, style.fillColor], angleDeg: 0 },
    sinhalaFillColor: null,
    englishFillColor: null,
    firstWordAccentColor: null,
    shadowPreset: "default",
    glow: { color: "#ffffff", blurEm: 0, strength: 0 },
  };
}

function migrateStage2dFonts(
  style: LegacyCaptionGlobalStyleV9 | CaptionGlobalStyle,
): CaptionGlobalStyle {
  return "sinhalaFontFamily" in style
    ? style
    : { ...style, sinhalaFontFamily: "noto-sans-sinhala" };
}

function migrateLegacyStyle(
  legacy: LegacyProjectDocumentV1["globalStyle"],
): CaptionGlobalStyle {
  return {
    ...DEFAULT_GLOBAL_STYLE,
    ...legacy,
    fontSize: legacy.fs,
    fontWeight: legacy.bold ? 700 : 400,
    fillColor: legacy.fc,
    outlineColor: legacy.sc,
    outlineWidthEm: legacy.sw,
    background: {
      ...DEFAULT_GLOBAL_STYLE.background,
      mode: legacy.pill ? "pill" : "none",
    },
  };
}

export function resolveCaptionStyle(
  document: ProjectDocument,
  cue: CaptionCue,
): CaptionGlobalStyle {
  return {
    ...document.globalStyle,
    ...cue.styleOverride,
    background: {
      ...document.globalStyle.background,
      ...cue.styleOverride?.background,
    },
    textFill: {
      ...document.globalStyle.textFill,
      ...cue.styleOverride?.textFill,
      stops: cue.styleOverride?.textFill?.stops ?? document.globalStyle.textFill.stops,
    },
    glow: {
      ...document.globalStyle.glow,
      ...cue.styleOverride?.glow,
    },
  };
}

export function resolveCaptionTransition(
  document: ProjectDocument,
  cue: CaptionCue | undefined,
): CaptionTransition {
  return cue?.transitionOverride ?? document.transition;
}

export function resolveCaptionHighlight(
  document: ProjectDocument,
  cue: CaptionCue | undefined,
): CaptionHighlightSettings {
  return cue?.highlightOverride ?? document.highlight;
}

export function resolveWordTiming(
  document: ProjectDocument,
  cue: CaptionCue | undefined,
): CaptionWordTiming {
  return cue?.wordTimingOverride ?? document.wordTiming;
}

export function resolveCaptionPosition(
  document: ProjectDocument,
  cue: CaptionCue | undefined,
): CaptionPosition {
  return cue?.positionOverride ?? document.position;
}

export function createProjectDocument(
  overrides: Partial<ProjectDocument> = {},
): ProjectDocument {
  return {
    version: PROJECT_DOCUMENT_VERSION,
    cues: [],
    globalStyle: { ...DEFAULT_GLOBAL_STYLE },
    position: { ...DEFAULT_CAPTION_POSITION },
    highlight: {
      ...DEFAULT_HIGHLIGHT_SETTINGS,
      activeWordBox: { ...DEFAULT_HIGHLIGHT_SETTINGS.activeWordBox },
    },
    transition: { ...DEFAULT_CAPTION_TRANSITION },
    wordTiming: { ...DEFAULT_WORD_TIMING },
    wordGrouping: null,
    safeZone: false,
    selectedCueId: null,
    timelineZoom: 1,
    ...overrides,
  };
}

export type TranscriptionCaption = Readonly<{
  s: number;
  e: number;
  t: string;
}> & Partial<TranscribedTiming>;

type IdFactory = () => string;

let fallbackIdSequence = 0;

function defaultIdFactory(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  fallbackIdSequence += 1;
  return `captiondeck-${Date.now().toString(36)}-${fallbackIdSequence.toString(36)}`;
}

function tokenize(text: string): string[] {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u) : [];
}

function approximateBoundaries(
  startMs: number,
  endMs: number,
  wordCount: number,
  index: number,
): Pick<TimedWord, "startMs" | "endMs"> {
  const durationMs = endMs - startMs;
  const boundary = (position: number) => Math.min(
    endMs,
    startMs + Math.round(durationMs * position / wordCount),
  );
  return {
    startMs: index === 0 ? startMs : boundary(index),
    endMs: index === wordCount - 1 ? endMs : boundary(index + 1),
  };
}

export function recalculateApproximateWords(
  cue: CaptionCue,
  updates: Partial<Pick<CaptionCue, "text" | "startMs" | "endMs">> = {},
  createId: IdFactory = defaultIdFactory,
): CaptionCue {
  const next = { ...cue, ...updates };
  const tokens = tokenize(next.text);
  const words = tokens.map((text, index): TimedWord => {
    const existing = cue.words[index];
    if (
      existing &&
      existing.text === text &&
      existing.timingSource !== "approximate"
    ) {
      return { ...existing };
    }
    return {
      id: existing?.id ?? createId(),
      text,
      ...approximateBoundaries(next.startMs, next.endMs, tokens.length, index),
      timingSource: "approximate",
    };
  });
  return { ...next, words };
}

export function updateCueTextPreservingManualTiming(
  cue: CaptionCue,
  text: string,
): Readonly<{ cue: CaptionCue; manualTimingReset: boolean }> {
  const tokens = tokenize(text);
  const hasManualTiming = cue.words.some((word) => word.timingSource === "manual");
  if (hasManualTiming && tokens.length === cue.words.length) {
    return {
      cue: {
        ...cue,
        text,
        words: cue.words.map((word, index) => ({
          ...word,
          text: tokens[index],
          timingSource: "manual",
        })),
      },
      manualTimingReset: false,
    };
  }
  const manualTimingReset = hasManualTiming && tokens.length !== cue.words.length;
  return {
    cue: recalculateApproximateWords(
      manualTimingReset
        ? { ...cue, words: cue.words.map((word) => ({ ...word, timingSource: "approximate" })) }
        : cue,
      { text },
    ),
    manualTimingReset,
  };
}

export function fromTranscriptionResult(
  captions: readonly TranscriptionCaption[],
  createId: IdFactory = defaultIdFactory,
): CaptionCue[] {
  return captions.map((caption, index) => {
    const cue: CaptionCue = {
      id: createId(),
      startMs: Math.round(caption.s * 1_000),
      endMs: Math.round(caption.e * 1_000),
      text: caption.t,
      words: [],
      sourceSentenceId: `sentence-${index + 1}`,
    };
    const base = !caption.words
      ? recalculateApproximateWords(cue, {}, createId)
      : (() => {
          const timing = resolveTranscribedWords(
            caption.t,
            caption.s,
            caption.e,
            caption.timingSource === "model" ? caption.words : undefined,
          );
          return {
            ...cue,
            words: timing.words.map((word) => ({
              id: createId(),
              text: word.text,
              startMs: word.start * 1_000,
              endMs: word.end * 1_000,
              timingSource: timing.timingSource === "model" ? "provider" as const : "approximate" as const,
            })),
          };
        })();
    return {
      ...base,
      words: base.words.map((word, wordIndex) => ({
        ...word,
        id: alignmentWordId(index, wordIndex),
      })),
    };
  });
}

export function toRenderCaptions(
  documentOrCues: Pick<ProjectDocument, "cues"> | readonly CaptionCue[],
  options: Readonly<{ forceUnicodeRendering?: boolean }> = {},
): RenderCaption[] {
  const cues = "cues" in documentOrCues
    ? documentOrCues.cues
    : documentOrCues;
  const document = "cues" in documentOrCues ? documentOrCues as ProjectDocument : null;
  return cues.map((cue) => {
    const mappedWords = document
      ? mapWordTimes(cue.words, cue.startMs, cue.endMs, resolveWordTiming(document, cue)).words
      : null;
    return ({
    s: cue.startMs / 1_000,
    e: cue.endMs / 1_000,
    t: cue.text,
    ...(document ? {
      cueId: cue.id,
      hasPositionOverride: Boolean(cue.positionOverride),
      style: {
        ...resolveCaptionStyle(document, cue),
        ...(options.forceUnicodeRendering ? { sinhalaRendering: "unicode" as const } : {}),
        yPosition: resolveCaptionPosition(document, cue).y,
        placement: resolveCaptionPosition(document, cue),
      },
      words: cue.words.map((word, index) => ({
        text: word.text,
        start: (mappedWords?.[index].startMs ?? word.startMs) / 1_000,
        end: (mappedWords?.[index].endMs ?? word.endMs) / 1_000,
      })),
      highlight: resolveCaptionHighlight(document, cue),
      transition: resolveCaptionTransition(document, cue),
    } : {}),
    });
  });
}

export function hasApproximateTiming(document: ProjectDocument): boolean {
  return document.cues.some((cue) =>
    cue.words.some((word) => word.timingSource === "approximate")
  );
}

export type DocumentValidationErrorCode =
  | "TIME_NOT_FINITE"
  | "START_NEGATIVE"
  | "END_NOT_AFTER_START"
  | "CUE_TOO_SHORT"
  | "END_PAST_DURATION"
  | "WORD_OUTSIDE_CUE"
  | "CUE_OVERLAP"
  | "DUPLICATE_CUE_ID"
  | "DUPLICATE_WORD_ID"
  | "POSITION_OUT_OF_RANGE"
  | "WORD_TIMING_INVALID"
  | "HIGHLIGHT_SETTING_INVALID"
  | "TRANSITION_SETTING_INVALID"
  | "SINHALA_RENDERING_INVALID"
  | "STYLE_SETTING_INVALID";

export type DocumentValidationError = Readonly<{
  code: DocumentValidationErrorCode;
  cueId?: string;
  wordId?: string;
}>;

export type DocumentValidationResult =
  | Readonly<{ valid: true; errors: readonly [] }>
  | Readonly<{ valid: false; errors: readonly DocumentValidationError[] }>;

function isValidCaptionPosition(position: CaptionPosition): boolean {
  return Number.isFinite(position.x) &&
    Number.isFinite(position.y) &&
    position.x >= 0 &&
    position.x <= 1 &&
    position.y >= 0 &&
    position.y <= 1;
}

const STYLE_COLOR_PATTERN = /^(?:#[0-9a-f]{6}|rgba?\(.+\))$/iu;

export function isValidScriptSizeScale(value: unknown): boolean {
  return value === undefined ||
    (typeof value === "number" && Number.isFinite(value) && value >= 0.6 && value <= 1.6);
}

export function isValidCaptionRotation(value: unknown): boolean {
  return value === undefined ||
    (typeof value === "number" && Number.isFinite(value) && value >= -180 && value <= 180);
}

export function isValidCaptionOpacity(value: unknown): boolean {
  return value === undefined ||
    (typeof value === "number" && Number.isFinite(value) && value >= 0.1 && value <= 1);
}

function isValidStyleEngine(style: CaptionGlobalStyle): boolean {
  const colors = [
    ...style.textFill.stops,
    style.sinhalaFillColor,
    style.englishFillColor,
    style.firstWordAccentColor,
    style.glow.color,
  ].filter((color): color is string => color !== null);
  return (isImportedFontId(style.fontFamily) || isEnglishFontId(style.fontFamily) || style.fontFamily === "noto-sans-sinhala") &&
    (isImportedFontId(style.sinhalaFontFamily) || isSinhalaFontId(style.sinhalaFontFamily)) &&
    (style.textFill.mode === "solid" || style.textFill.mode === "linear-gradient") &&
    (style.textFill.stops.length === 2 || style.textFill.stops.length === 3) &&
    colors.every((color) => STYLE_COLOR_PATTERN.test(color)) &&
    Number.isFinite(style.textFill.angleDeg) &&
    style.textFill.angleDeg >= 0 && style.textFill.angleDeg <= 360 &&
    CAPTION_SHADOW_PRESETS.includes(style.shadowPreset) &&
    Number.isFinite(style.glow.blurEm) && style.glow.blurEm >= 0 && style.glow.blurEm <= 1 &&
    Number.isFinite(style.glow.strength) && style.glow.strength >= 0 && style.glow.strength <= 1 &&
    isValidScriptSizeScale(style.sinhalaSizeScale) &&
    isValidScriptSizeScale(style.latinSizeScale) &&
    isValidCaptionRotation(style.rotationDeg) &&
    isValidCaptionOpacity(style.opacity);
}

function isValidCaptionHighlight(highlight: CaptionHighlightSettings): boolean {
  return ["off", "active-word", "sweep"].includes(highlight.mode) &&
    STYLE_COLOR_PATTERN.test(highlight.activeWordTextColor) &&
    STYLE_COLOR_PATTERN.test(highlight.sweptColor) &&
    (highlight.baseColor === null || STYLE_COLOR_PATTERN.test(highlight.baseColor)) &&
    ["ltr", "rtl"].includes(highlight.direction) &&
    typeof highlight.keepFilled === "boolean" &&
    Number.isFinite(highlight.featherEm) && highlight.featherEm >= 0 && highlight.featherEm <= 1 &&
    Number.isFinite(highlight.activeWordBox.opacity) && highlight.activeWordBox.opacity >= 0 &&
    highlight.activeWordBox.opacity <= 1 &&
    Number.isFinite(highlight.activeWordBox.paddingEm) && highlight.activeWordBox.paddingEm >= 0 &&
    Number.isFinite(highlight.activeWordBox.radiusEm) && highlight.activeWordBox.radiusEm >= 0;
}

export function validateDocument(
  document: ProjectDocument,
  videoDurationMs: number,
): DocumentValidationResult {
  const errors: DocumentValidationError[] = [];
  const cueIds = new Set<string>();
  const wordIds = new Set<string>();

  if (!isValidCaptionPosition(document.position)) {
    errors.push({ code: "POSITION_OUT_OF_RANGE" });
  }
  if (!isValidCaptionHighlight(document.highlight)) {
    errors.push({ code: "HIGHLIGHT_SETTING_INVALID" });
  }
  if (!isValidWordTiming(document.wordTiming)) {
    errors.push({ code: "WORD_TIMING_INVALID" });
  }
  if (!isCaptionTransition(document.transition)) {
    errors.push({ code: "TRANSITION_SETTING_INVALID" });
  }
  if (!SINHALA_RENDERING_MODES.includes(document.globalStyle.sinhalaRendering)) {
    errors.push({ code: "SINHALA_RENDERING_INVALID" });
  }
  if (!isValidStyleEngine(document.globalStyle)) {
    errors.push({ code: "STYLE_SETTING_INVALID" });
  }

  for (const cue of document.cues) {
    if (cue.highlightOverride && !isValidCaptionHighlight(cue.highlightOverride)) {
      errors.push({ code: "HIGHLIGHT_SETTING_INVALID", cueId: cue.id });
    }
    if (cue.wordTimingOverride && !isValidWordTiming(cue.wordTimingOverride)) {
      errors.push({ code: "WORD_TIMING_INVALID", cueId: cue.id });
    }
    if (cue.transitionOverride && !isCaptionTransition(cue.transitionOverride)) {
      errors.push({ code: "TRANSITION_SETTING_INVALID", cueId: cue.id });
    }
    if (cue.positionOverride && !isValidCaptionPosition(cue.positionOverride)) {
      errors.push({ code: "POSITION_OUT_OF_RANGE", cueId: cue.id });
    }
    if (
      cue.styleOverride?.sinhalaRendering !== undefined &&
      !SINHALA_RENDERING_MODES.includes(cue.styleOverride.sinhalaRendering)
    ) {
      errors.push({ code: "SINHALA_RENDERING_INVALID", cueId: cue.id });
    }
    if (cue.styleOverride && !isValidStyleEngine(resolveCaptionStyle(document, cue))) {
      errors.push({ code: "STYLE_SETTING_INVALID", cueId: cue.id });
    }
    if (cueIds.has(cue.id)) {
      errors.push({ code: "DUPLICATE_CUE_ID", cueId: cue.id });
    }
    cueIds.add(cue.id);

    if (!Number.isFinite(cue.startMs) || !Number.isFinite(cue.endMs)) {
      errors.push({ code: "TIME_NOT_FINITE", cueId: cue.id });
      continue;
    }
    if (cue.startMs < 0) {
      errors.push({ code: "START_NEGATIVE", cueId: cue.id });
    }
    if (cue.endMs <= cue.startMs) {
      errors.push({ code: "END_NOT_AFTER_START", cueId: cue.id });
    } else if (cue.endMs - cue.startMs < MINIMUM_CUE_DURATION_MS) {
      errors.push({ code: "CUE_TOO_SHORT", cueId: cue.id });
    }
    if (cue.endMs > videoDurationMs) {
      errors.push({ code: "END_PAST_DURATION", cueId: cue.id });
    }

    for (const word of cue.words) {
      if (wordIds.has(word.id)) {
        errors.push({
          code: "DUPLICATE_WORD_ID",
          cueId: cue.id,
          wordId: word.id,
        });
      }
      wordIds.add(word.id);
      if (
        !Number.isFinite(word.startMs) ||
        !Number.isFinite(word.endMs) ||
        word.startMs < cue.startMs ||
        word.endMs > cue.endMs ||
        word.endMs <= word.startMs
      ) {
        errors.push({
          code: "WORD_OUTSIDE_CUE",
          cueId: cue.id,
          wordId: word.id,
        });
      }
    }
  }

  const chronological = [...document.cues].sort(
    (left, right) => left.startMs - right.startMs || left.endMs - right.endMs,
  );
  for (let index = 1; index < chronological.length; index += 1) {
    if (chronological[index].startMs < chronological[index - 1].endMs) {
      errors.push({ code: "CUE_OVERLAP", cueId: chronological[index].id });
    }
  }

  return errors.length === 0
    ? { valid: true, errors: [] }
    : { valid: false, errors };
}
