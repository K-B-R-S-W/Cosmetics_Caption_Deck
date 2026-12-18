import { isImportedFontId } from "../userFonts/types";
import {
  CAPTION_FONT_FAMILIES,
  CAPTION_SINHALA_FONT_FAMILIES,
  CAPTION_FONT_WEIGHTS,
  DEFAULT_CAPTION_POSITION,
  DEFAULT_GLOBAL_STYLE,
  DEFAULT_HIGHLIGHT_SETTINGS,
  type CaptionGlobalStyle,
  type CaptionHighlightSettings,
  type LegacyCaptionHighlightSettings,
  type CaptionPosition,
  type ProjectDocument,
  type RegroupMode,
} from "./document";
import {
  CAPTION_TRANSITION_EFFECTS,
  DEFAULT_CAPTION_TRANSITION,
  isCaptionTransition,
  type CaptionTransition,
} from "./transitions";

export const PROJECT_STYLE_PRESET_VERSION = 5 as const;
export const PROJECT_STYLE_PRESET_NAME_MAX_LENGTH = 60;

export type ProjectStyleConfiguration = Readonly<{
  style: CaptionGlobalStyle;
  highlight: CaptionHighlightSettings;
  position: CaptionPosition;
  grouping: RegroupMode;
  transition: CaptionTransition;
}>;

export type ProjectStylePreset = ProjectStyleConfiguration & Readonly<{
  version: 5;
  name: string;
}>;

type LegacyProjectStylePresetV4 = Omit<ProjectStylePreset, "version" | "highlight"> &
  Readonly<{ version: 4; highlight: LegacyCaptionHighlightSettings }>;

type LegacyProjectStylePresetV0 = Omit<LegacyProjectStylePresetV4, "version" | "position"> &
  Readonly<{
    version: 0;
    position: Pick<CaptionPosition, "x" | "y">;
  }>;

type LegacyProjectStylePresetV1 = Omit<LegacyProjectStylePresetV4, "version" | "style"> &
  Readonly<{
    version: 1;
    style: Omit<CaptionGlobalStyle,
      "sinhalaRendering" | "textFill" | "sinhalaFillColor" |
      "englishFillColor" | "firstWordAccentColor" | "shadowPreset" | "glow">;
  }>;

type LegacyProjectStylePresetV2 = Omit<LegacyProjectStylePresetV4, "version" | "style"> &
  Readonly<{
    version: 2;
    style: Omit<CaptionGlobalStyle,
      "textFill" | "sinhalaFillColor" | "englishFillColor" |
      "firstWordAccentColor" | "shadowPreset" | "glow">;
  }>;

type LegacyProjectStylePresetV3 = Omit<LegacyProjectStylePresetV4, "version" | "style"> &
  Readonly<{
    version: 3;
    style: Omit<CaptionGlobalStyle, "sinhalaFontFamily">;
  }>;

export type PresetValidationErrorCode =
  | "PRESET_NOT_OBJECT"
  | "PRESET_VERSION_REQUIRED"
  | "PRESET_VERSION_UNSUPPORTED"
  | "PRESET_NAME_INVALID"
  | "PRESET_DOCUMENT_INVALID";

export type PresetFallbackNoticeCode =
  | "FONT_FALLBACK_APPLIED"
  | "SETTING_FALLBACK_APPLIED";

export type PresetFallbackNotice = Readonly<{
  code: PresetFallbackNoticeCode;
  message: string;
}>;

export type ParseProjectStylePresetResult =
  | Readonly<{
      ok: true;
      preset: ProjectStylePreset;
      notices: readonly PresetFallbackNotice[];
    }>
  | Readonly<{
      ok: false;
      error: Readonly<{
        code: PresetValidationErrorCode;
        message: string;
      }>;
    }>;

const TOP_LEVEL_KEYS = [
  "version",
  "name",
  "style",
  "highlight",
  "position",
  "grouping",
  "transition",
] as const;
const STYLE_KEYS = Object.keys(DEFAULT_GLOBAL_STYLE).sort();
const OPTIONAL_STYLE_KEYS = ["sinhalaSizeScale", "latinSizeScale", "rotationDeg", "opacity"] as const;
const STYLE_KEYS_V3 = STYLE_KEYS.filter((key) => key !== "sinhalaFontFamily");
const STYLE_ENGINE_KEYS = [
  "textFill", "sinhalaFillColor", "englishFillColor", "firstWordAccentColor",
  "shadowPreset", "glow",
];
const STYLE_KEYS_V2 = STYLE_KEYS.filter((key) => !STYLE_ENGINE_KEYS.includes(key));
const STYLE_KEYS_V1 = STYLE_KEYS_V2.filter((key) => key !== "sinhalaRendering");
const BACKGROUND_KEYS = ["mode", "color", "opacity", "paddingEm", "radiusEm"];
const TEXT_FILL_KEYS = ["mode", "stops", "angleDeg"];
const GLOW_KEYS = ["color", "blurEm", "strength"];
const LEGACY_HIGHLIGHT_KEYS = ["enabled", "activeWordTextColor", "activeWordBox"];
const HIGHLIGHT_KEYS = [
  "mode", "activeWordTextColor", "activeWordBox", "sweptColor", "baseColor",
  "direction", "keepFilled", "featherEm",
];
const ACTIVE_WORD_BOX_KEYS = [
  "enabled",
  "fillColor",
  "textColor",
  "opacity",
  "paddingEm",
  "radiusEm",
];
const POSITION_KEYS_V1 = ["x", "y", "clampToFrame", "snapToSafeZone"];
const POSITION_KEYS_V0 = ["x", "y"];
const TRANSITION_KEYS = ["effect", "entranceDurationMs", "speed"];
const COLOR_PATTERN = /^(?:#[0-9a-f]{6}|rgba?\(\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?(?:\s*,\s*(?:0(?:\.\d+)?|1(?:\.0+)?))?\s*\))$/iu;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return actual.length === sortedExpected.length &&
    actual.every((key, index) => key === sortedExpected[index]);
}

function hasStyleKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const actual = Object.keys(value);
  return required.every((key) => actual.includes(key)) &&
    actual.every((key) => required.includes(key) || optional.includes(key));
}

function optionalScale(value: unknown): boolean {
  return value === undefined || finiteBetween(value, 0.6, 1.6);
}

function finiteBetween(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= minimum && value <= maximum;
}

function isColor(value: unknown): value is string {
  return typeof value === "string" && value.length <= 80 && COLOR_PATTERN.test(value);
}

function isGrouping(value: unknown): value is RegroupMode {
  return value === "auto" || value === 2 || value === 3 || value === 4 || value === 5;
}

function invalid(
  code: PresetValidationErrorCode,
  message: string,
): ParseProjectStylePresetResult {
  return { ok: false, error: { code, message } };
}

export function validateProjectStylePresetName(name: unknown):
  | Readonly<{ ok: true; name: string }>
  | Readonly<{ ok: false; code: "PRESET_NAME_INVALID"; message: string }> {
  if (typeof name !== "string") {
    return {
      ok: false,
      code: "PRESET_NAME_INVALID",
      message: "Enter a preset name between 1 and 60 characters.",
    };
  }
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= PROJECT_STYLE_PRESET_NAME_MAX_LENGTH
    ? { ok: true, name: trimmed }
    : {
        ok: false,
        code: "PRESET_NAME_INVALID",
        message: "Enter a preset name between 1 and 60 characters.",
      };
}

function normalizeStyle(
  input: unknown,
  notices: PresetFallbackNotice[],
  version: 0 | 1 | 2 | 3 | 4 | 5,
): CaptionGlobalStyle | null {
  if (!isRecord(input) || !(version >= 4
    ? hasStyleKeys(input, STYLE_KEYS, OPTIONAL_STYLE_KEYS)
    : hasExactKeys(
      input,
      version === 3 ? STYLE_KEYS_V3 : version === 2 ? STYLE_KEYS_V2 : STYLE_KEYS_V1,
    ))) return null;
  if (!isRecord(input.background) || !hasExactKeys(input.background, BACKGROUND_KEYS)) {
    return null;
  }

  const style = structuredClone(input) as Record<string, unknown>;
  if (version < 2) {
    style.sinhalaRendering = "unicode";
  }
  if (version < PROJECT_STYLE_PRESET_VERSION) {
    if (version === 3) {
      style.sinhalaFontFamily = "noto-sans-sinhala";
    }
  }
  if (version < 3) {
    style.textFill = {
      mode: "solid",
      stops: [style.fillColor, style.fillColor],
      angleDeg: 0,
    };
    style.sinhalaFillColor = null;
    style.englishFillColor = null;
    style.firstWordAccentColor = null;
    style.shadowPreset = "default";
    style.glow = { color: "#ffffff", blurEm: 0, strength: 0 };
    style.sinhalaFontFamily = "noto-sans-sinhala";
  }
  if (!isRecord(style.textFill) || !hasExactKeys(style.textFill, TEXT_FILL_KEYS) ||
    !isRecord(style.glow) || !hasExactKeys(style.glow, GLOW_KEYS)) return null;
  const background = style.background as Record<string, unknown>;
  const textFill = style.textFill as Record<string, unknown>;
  const glow = style.glow as Record<string, unknown>;
  if (
    typeof style.fontFamily !== "string" ||
    (!isImportedFontId(style.fontFamily) && !CAPTION_FONT_FAMILIES.includes(style.fontFamily as never))
  ) {
    style.fontFamily = "inter";
    notices.push({
      code: "FONT_FALLBACK_APPLIED",
      message: "An unavailable font was replaced with bundled Inter; Sinhala runs use bundled Noto Sans Sinhala.",
    });
  }
  if (
    typeof style.sinhalaFontFamily !== "string" ||
    (!isImportedFontId(style.sinhalaFontFamily) && !CAPTION_SINHALA_FONT_FAMILIES.includes(style.sinhalaFontFamily))
  ) {
    style.sinhalaFontFamily = "noto-sans-sinhala";
    notices.push({
      code: "FONT_FALLBACK_APPLIED",
      message: "An unavailable Sinhala font was replaced with bundled Noto Sans Sinhala.",
    });
  }
  if (!CAPTION_FONT_WEIGHTS.includes(style.fontWeight as never)) {
    style.fontWeight = 400;
    style.bold = false;
    notices.push({
      code: "SETTING_FALLBACK_APPLIED",
      message: "An unavailable font weight was replaced with verified Regular 400.",
    });
  }
  if (style.italic !== false) {
    style.italic = false;
    notices.push({
      code: "SETTING_FALLBACK_APPLIED",
      message: "Italic was disabled because the bundled caption files do not include an italic face.",
    });
  }
  if (!["none", "box", "pill"].includes(String(background.mode))) {
    background.mode = "none";
    notices.push({
      code: "SETTING_FALLBACK_APPLIED",
      message: "An unavailable caption background mode was replaced with no background.",
    });
  }
  if (!["left", "center", "right"].includes(String(style.alignment))) {
    style.alignment = "center";
    notices.push({
      code: "SETTING_FALLBACK_APPLIED",
      message: "An unavailable alignment was replaced with centered text.",
    });
  }

  if (
    !["unicode", "fm-abhaya"].includes(String(style.sinhalaRendering)) ||
    style.lay !== "over" ||
    typeof style.bold !== "boolean" ||
    typeof style.pill !== "boolean" ||
    !finiteBetween(style.fs, 0.005, 1) ||
    !finiteBetween(style.sw, 0, 2) ||
    !finiteBetween(style.bar, 0, 1) ||
    !finiteBetween(style.fontSize, 0.005, 1) ||
    !finiteBetween(style.letterSpacingEm, -1, 1) ||
    !finiteBetween(style.lineHeight, 0.5, 4) ||
    !finiteBetween(style.outlineWidthEm, 0, 2) ||
    !finiteBetween(style.shadowBlurEm, 0, 5) ||
    !finiteBetween(style.shadowOffsetXEm, -5, 5) ||
    !finiteBetween(style.shadowOffsetYEm, -5, 5) ||
    !finiteBetween(style.maxLineWidth, 0.05, 1) ||
    !optionalScale(style.sinhalaSizeScale) ||
    !optionalScale(style.latinSizeScale) ||
    !(style.rotationDeg === undefined || finiteBetween(style.rotationDeg, -180, 180)) ||
    !(style.opacity === undefined || finiteBetween(style.opacity, 0.1, 1)) ||
    !["solid", "linear-gradient"].includes(String(textFill.mode)) ||
    !Array.isArray(textFill.stops) ||
    ![2, 3].includes(textFill.stops.length) ||
    !textFill.stops.every(isColor) ||
    !finiteBetween(textFill.angleDeg, 0, 360) ||
    !["none", "soft", "default", "strong", "darker", "wide-blur", "custom"].includes(String(style.shadowPreset)) ||
    !isColor(glow.color) ||
    !finiteBetween(glow.blurEm, 0, 1) ||
    !finiteBetween(glow.strength, 0, 1) ||
    !finiteBetween(background.opacity, 0, 1) ||
    !finiteBetween(background.paddingEm, 0, 5) ||
    !finiteBetween(background.radiusEm, 0, 5) ||
    !isColor(style.fc) ||
    !isColor(style.sc) ||
    !isColor(style.fillColor) ||
    !isColor(style.outlineColor) ||
    !isColor(style.shadowColor) ||
    !isColor(background.color) ||
    ![style.sinhalaFillColor, style.englishFillColor, style.firstWordAccentColor]
      .every((color) => color === null || isColor(color))
  ) {
    return null;
  }
  return style as unknown as CaptionGlobalStyle;
}

function normalizeHighlight(
  input: unknown,
  version: 0 | 1 | 2 | 3 | 4 | 5,
): CaptionHighlightSettings | null {
  if (!isRecord(input) || !hasExactKeys(
    input,
    version === PROJECT_STYLE_PRESET_VERSION ? HIGHLIGHT_KEYS : LEGACY_HIGHLIGHT_KEYS,
  ) ||
    !isRecord(input.activeWordBox) ||
    !hasExactKeys(input.activeWordBox, ACTIVE_WORD_BOX_KEYS)) return null;
  const box = input.activeWordBox;
  if (
    !isColor(input.activeWordTextColor) ||
    typeof box.enabled !== "boolean" ||
    !isColor(box.fillColor) ||
    !isColor(box.textColor) ||
    !finiteBetween(box.opacity, 0, 1) ||
    !finiteBetween(box.paddingEm, 0, 5) ||
    !finiteBetween(box.radiusEm, 0, 5)
  ) return null;
  if (version < PROJECT_STYLE_PRESET_VERSION) {
    if (typeof input.enabled !== "boolean") return null;
    return {
      ...DEFAULT_HIGHLIGHT_SETTINGS,
      mode: input.enabled ? "active-word" : "off",
      activeWordTextColor: input.activeWordTextColor,
      activeWordBox: structuredClone(input.activeWordBox) as CaptionHighlightSettings["activeWordBox"],
    };
  }
  if (
    !["off", "active-word", "sweep"].includes(String(input.mode)) ||
    !isColor(input.sweptColor) ||
    !(input.baseColor === null || isColor(input.baseColor)) ||
    !["ltr", "rtl"].includes(String(input.direction)) ||
    typeof input.keepFilled !== "boolean" ||
    !finiteBetween(input.featherEm, 0, 1)
  ) return null;
  return structuredClone(input) as CaptionHighlightSettings;
}

function normalizePosition(input: unknown, version: 0 | 1): CaptionPosition | null {
  if (!isRecord(input) || !hasExactKeys(
    input,
    version === 0 ? POSITION_KEYS_V0 : POSITION_KEYS_V1,
  )) return null;
  if (!finiteBetween(input.x, 0, 1) || !finiteBetween(input.y, 0, 1)) return null;
  if (version === 1 && (
    typeof input.clampToFrame !== "boolean" ||
    typeof input.snapToSafeZone !== "boolean"
  )) return null;
  return version === 0
    ? { ...DEFAULT_CAPTION_POSITION, x: input.x, y: input.y }
    : structuredClone(input) as CaptionPosition;
}

function normalizeTransition(
  input: unknown,
  notices: PresetFallbackNotice[],
): CaptionTransition | null {
  if (!isRecord(input) || !hasExactKeys(input, TRANSITION_KEYS)) return null;
  const transition = structuredClone(input) as Record<string, unknown>;
  if (!CAPTION_TRANSITION_EFFECTS.includes(transition.effect as never)) {
    transition.effect = DEFAULT_CAPTION_TRANSITION.effect;
    notices.push({
      code: "SETTING_FALLBACK_APPLIED",
      message: "An unavailable transition was replaced with None.",
    });
  }
  const candidate: CaptionTransition = {
    effect: transition.effect as CaptionTransition["effect"],
    entranceDurationMs: transition.entranceDurationMs as number,
    speed: transition.speed as number,
  };
  return isCaptionTransition(candidate) ? candidate : null;
}

export function parseProjectStylePreset(input: unknown): ParseProjectStylePresetResult {
  if (!isRecord(input)) {
    return invalid("PRESET_NOT_OBJECT", "The preset document must be a JSON object.");
  }
  if (typeof input.version !== "number" || !Number.isInteger(input.version)) {
    return invalid("PRESET_VERSION_REQUIRED", "The preset document needs a numeric version.");
  }
  if (![0, 1, 2, 3, 4, PROJECT_STYLE_PRESET_VERSION].includes(input.version)) {
    return invalid(
      "PRESET_VERSION_UNSUPPORTED",
      input.version > PROJECT_STYLE_PRESET_VERSION
        ? "This preset was created by a newer CaptionDeck version."
        : "This preset version is not supported by CaptionDeck.",
    );
  }
  if (!hasExactKeys(input, TOP_LEVEL_KEYS)) {
    return invalid("PRESET_DOCUMENT_INVALID", "The preset document contains missing or unknown settings.");
  }
  const nameResult = validateProjectStylePresetName(input.name);
  if (!nameResult.ok) return invalid(nameResult.code, nameResult.message);
  const name = nameResult.name;

  const notices: PresetFallbackNotice[] = [];
  const presetVersion = input.version as 0 | 1 | 2 | 3 | 4 | 5;
  const style = normalizeStyle(input.style, notices, presetVersion);
  const highlight = normalizeHighlight(input.highlight, presetVersion);
  const position = normalizePosition(input.position, input.version === 0 ? 0 : 1);
  const transition = normalizeTransition(input.transition, notices);
  let grouping = input.grouping;
  if (!isGrouping(grouping)) {
    grouping = "auto";
    notices.push({
      code: "SETTING_FALLBACK_APPLIED",
      message: "An unavailable word grouping was replaced with Auto.",
    });
  }
  if (!style || !highlight || !position || !transition) {
    return invalid("PRESET_DOCUMENT_INVALID", "The preset document contains invalid settings.");
  }

  return {
    ok: true,
    preset: {
      version: PROJECT_STYLE_PRESET_VERSION,
      name,
      style,
      highlight,
      position,
      grouping: grouping as RegroupMode,
      transition,
    },
    notices,
  };
}

export function createProjectStylePreset(
  name: string,
  document: ProjectDocument,
): ParseProjectStylePresetResult {
  return parseProjectStylePreset({
    version: PROJECT_STYLE_PRESET_VERSION,
    name,
    style: structuredClone(document.globalStyle),
    highlight: structuredClone(document.highlight),
    position: structuredClone(document.position),
    grouping: document.wordGrouping ?? "auto",
    transition: structuredClone(document.transition),
  });
}

export function isProjectStyleConfiguration(
  input: unknown,
): input is ProjectStyleConfiguration {
  if (!isRecord(input)) return false;
  const parsed = parseProjectStylePreset({
    version: PROJECT_STYLE_PRESET_VERSION,
    name: "Validation",
    ...input,
  });
  return parsed.ok && parsed.notices.length === 0;
}

export function applyStyleConfiguration(
  document: ProjectDocument,
  configuration: ProjectStyleConfiguration,
  clearPerCueOverrides = false,
  preserveScales = false,
): ProjectDocument {
  const globalStyle = structuredClone(configuration.style);
  if (preserveScales) {
    for (const key of OPTIONAL_STYLE_KEYS) {
      const current = document.globalStyle[key];
      if (current === undefined) delete globalStyle[key];
      else globalStyle[key] = current;
    }
  }
  return {
    ...document,
    globalStyle,
    highlight: structuredClone(configuration.highlight),
    position: structuredClone(configuration.position),
    wordGrouping: configuration.grouping,
    transition: structuredClone(configuration.transition),
    cues: clearPerCueOverrides
      ? document.cues.map((cue) => {
          const {
            styleOverrideId: _styleOverrideId,
            styleOverride: _styleOverride,
            highlightOverride: _highlightOverride,
            transitionOverride: _transitionOverride,
            positionOverride: _positionOverride,
            ...withoutOverrides
          } = cue;
          return withoutOverrides;
        })
      : document.cues,
  };
}

export function configurationFromPreset(
  preset: ProjectStylePreset,
): ProjectStyleConfiguration {
  return {
    style: structuredClone(preset.style),
    highlight: structuredClone(preset.highlight),
    position: structuredClone(preset.position),
    grouping: preset.grouping,
    transition: structuredClone(preset.transition),
  };
}

export type {
  LegacyProjectStylePresetV0,
  LegacyProjectStylePresetV1,
  LegacyProjectStylePresetV2,
  LegacyProjectStylePresetV3,
  LegacyProjectStylePresetV4,
};
