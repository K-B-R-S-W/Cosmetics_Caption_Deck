import {
  CAPTION_HIGHLIGHT_COLORS,
  DEFAULT_CAPTION_POSITION,
  DEFAULT_GLOBAL_STYLE,
  DEFAULT_HIGHLIGHT_SETTINGS,
  type CaptionGlobalStyle,
} from "./document";
import type { ProjectStyleConfiguration } from "./presets";
import { DEFAULT_CAPTION_TRANSITION } from "./transitions";

export const CAPTION_TEMPLATE_SAMPLE = "අද අපි බලමු හොඳම skincare products";

export type CaptionTemplateId =
  | "default"
  | "clean-white"
  | "green-spoken"
  | "orange-red"
  | "cyan-boxed"
  | "gold-block";

export type BuiltinCaptionTemplate = ProjectStyleConfiguration & Readonly<{
  id: CaptionTemplateId;
  name: string;
  description: string;
  colorApproval: "proposed";
}>;

/**
 * These are proposed footage-caption colors, not approved UI chrome tokens.
 * They mirror the --cap-* tokens and remain subject to owner readability review.
 */
export const PROPOSED_TEMPLATE_COLORS = Object.freeze({
  white: "#FFFFFF",
  black: "#000000",
  green: "#7CFF6B",
  orange: "#FF8A3D",
  red: "#FF4F45",
  cyan: "#22D3EE",
  gold: "#F5C542",
});

function makeStyle(
  overrides: Partial<CaptionGlobalStyle> & {
    background?: Partial<CaptionGlobalStyle["background"]>;
  } = {},
): CaptionGlobalStyle {
  const background = {
    ...DEFAULT_GLOBAL_STYLE.background,
    ...overrides.background,
  };
  const style = {
    ...DEFAULT_GLOBAL_STYLE,
    ...overrides,
    background,
  };
  return {
    ...style,
    fs: style.fontSize,
    fc: style.fillColor,
    sc: style.outlineColor,
    sw: style.outlineWidthEm,
    bold: style.fontWeight === 700,
    pill: style.background.mode === "pill",
  };
}

function makeHighlight(
  overrides: Omit<Partial<typeof DEFAULT_HIGHLIGHT_SETTINGS>, "activeWordBox"> & {
    activeWordBox?: Partial<typeof DEFAULT_HIGHLIGHT_SETTINGS.activeWordBox>;
  } = {},
) {
  return {
    ...DEFAULT_HIGHLIGHT_SETTINGS,
    ...overrides,
    activeWordBox: {
      ...DEFAULT_HIGHLIGHT_SETTINGS.activeWordBox,
      ...overrides.activeWordBox,
    },
  };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value as Record<string, unknown>).forEach(deepFreeze);
  }
  return value;
}

const base = {
  colorApproval: "proposed" as const,
};

export const BUILTIN_CAPTION_TEMPLATES: readonly BuiltinCaptionTemplate[] = deepFreeze([
  {
    ...base,
    id: "default",
    name: "None / CaptionDeck default",
    description: "The editable CaptionDeck default without a template treatment.",
    style: makeStyle(),
    highlight: makeHighlight(),
    position: structuredClone(DEFAULT_CAPTION_POSITION),
    grouping: "auto",
    transition: structuredClone(DEFAULT_CAPTION_TRANSITION),
  },
  {
    ...base,
    id: "clean-white",
    name: "CaptionDeck Clean",
    description: "White text with a crisp black outline.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.white,
      outlineColor: PROPOSED_TEMPLATE_COLORS.black,
      outlineWidthEm: 0.16,
      shadowBlurEm: 0,
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.78 },
    grouping: 4,
    transition: { effect: "fade", entranceDurationMs: 420, speed: 1 },
  },
  {
    ...base,
    id: "green-spoken",
    name: "CaptionDeck Spoken Green",
    description: "Clean white copy with a green active word.",
    style: makeStyle({ fontFamily: "noto-sans-sinhala" }),
    highlight: makeHighlight({
      enabled: true,
      activeWordTextColor: PROPOSED_TEMPLATE_COLORS.green,
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.76 },
    grouping: 3,
    transition: { effect: "soft-rise", entranceDurationMs: 480, speed: 1 },
  },
  {
    ...base,
    id: "orange-red",
    name: "CaptionDeck Warm Emphasis",
    description: "Orange type with a red active-word emphasis.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.orange,
      outlineColor: PROPOSED_TEMPLATE_COLORS.black,
      outlineWidthEm: 0.2,
    }),
    highlight: makeHighlight({
      enabled: true,
      activeWordTextColor: PROPOSED_TEMPLATE_COLORS.red,
    }),
    position: structuredClone(DEFAULT_CAPTION_POSITION),
    grouping: 2,
    transition: { effect: "pop", entranceDurationMs: 380, speed: 1.1 },
  },
  {
    ...base,
    id: "cyan-boxed",
    name: "CaptionDeck Cyan Box",
    description: "Dark text inside a cyan rounded box.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.black,
      outlineWidthEm: 0,
      background: {
        mode: "pill",
        color: PROPOSED_TEMPLATE_COLORS.cyan,
        opacity: 0.94,
        paddingEm: 0.42,
        radiusEm: 0.3,
      },
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.74 },
    grouping: 3,
    transition: { effect: "slide-up", entranceDurationMs: 460, speed: 1 },
  },
  {
    ...base,
    id: "gold-block",
    name: "CaptionDeck Gold Block",
    description: "Bold dark copy on a solid gold block.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.black,
      outlineWidthEm: 0,
      background: {
        mode: "box",
        color: PROPOSED_TEMPLATE_COLORS.gold,
        opacity: 0.96,
        paddingEm: 0.48,
        radiusEm: 0.08,
      },
    }),
    highlight: makeHighlight({
      enabled: true,
      activeWordTextColor: CAPTION_HIGHLIGHT_COLORS.white,
      activeWordBox: {
        enabled: true,
        fillColor: PROPOSED_TEMPLATE_COLORS.black,
        textColor: PROPOSED_TEMPLATE_COLORS.gold,
        opacity: 0.9,
      },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.8 },
    grouping: 4,
    transition: { effect: "fade", entranceDurationMs: 360, speed: 1 },
  },
]);

export function getBuiltinCaptionTemplate(
  id: CaptionTemplateId,
): BuiltinCaptionTemplate {
  const template = BUILTIN_CAPTION_TEMPLATES.find((item) => item.id === id);
  if (!template) throw new Error("Unknown CaptionDeck template.");
  return template;
}

export function configurationFromTemplate(
  template: BuiltinCaptionTemplate,
): ProjectStyleConfiguration {
  return {
    style: template.style,
    highlight: template.highlight,
    position: template.position,
    grouping: template.grouping,
    transition: template.transition,
  };
}
