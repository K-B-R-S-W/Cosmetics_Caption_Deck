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
  | "gold-block"
  | "soft-shadow"
  | "bold-impact"
  | "classic-subtitle"
  | "news-strip"
  | "beauty-pastel"
  | "highlighter"
  | "karaoke-pop"
  | "minimal-lower-third"
  | "big-centered-emphasis"
  | "mono-dark-box"
  | "sunrise-gold"
  | "spoken-teal";

export type BuiltinCaptionTemplate = ProjectStyleConfiguration & Readonly<{
  id: CaptionTemplateId;
  name: string;
  description: string;
  colorApproval: "proposed";
  colorRoles: TemplateColorRoles;
  colorVariants: readonly TemplateColorVariant[];
}>;

export type TemplateColorRoles = Readonly<{
  text: string;
  textSecond: string;
  accent: string;
  highlight: string;
  glow: string;
  outline: string;
  box: string;
}>;

export type TemplateColorVariant = Readonly<{
  id: string;
  name: string;
  roles: TemplateColorRoles;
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
  yellow: "#FFD84D",
  darkRed: "#751F28",
  softPink: "#F4C7D4",
  deepBrown: "#28191B",
  pink: "#FF5D9E",
  nearBlack: "#151515",
  warmWhite: "#F7F3EA",
  teal: "#20C7B0",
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

const TEMPLATE_CONFIGURATIONS: readonly Omit<BuiltinCaptionTemplate,
  "colorRoles" | "colorVariants">[] = [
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
  {
    ...base,
    id: "soft-shadow",
    name: "CaptionDeck Soft Shadow",
    description: "White text with a soft shadow and no outline.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.white,
      outlineWidthEm: 0,
      shadowColor: "rgba(0,0,0,0.72)",
      shadowBlurEm: 0.28,
      shadowOffsetYEm: 0.08,
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.77 },
    grouping: 4,
    transition: { effect: "fade", entranceDurationMs: 400, speed: 1 },
  },
  {
    ...base,
    id: "bold-impact",
    name: "CaptionDeck Bold Impact",
    description: "Heavy yellow text with a thick black outline.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fontSize: 0.064,
      fontWeight: 700,
      fillColor: PROPOSED_TEMPLATE_COLORS.yellow,
      outlineColor: PROPOSED_TEMPLATE_COLORS.black,
      outlineWidthEm: 0.24,
      shadowBlurEm: 0,
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.72 },
    grouping: 3,
    transition: { effect: "pop", entranceDurationMs: 360, speed: 1.1 },
  },
  {
    ...base,
    id: "classic-subtitle",
    name: "CaptionDeck Classic Subtitle",
    description: "White text on a translucent black box.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.white,
      outlineWidthEm: 0,
      background: {
        mode: "box",
        color: PROPOSED_TEMPLATE_COLORS.black,
        opacity: 0.72,
        paddingEm: 0.34,
        radiusEm: 0.08,
      },
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.82 },
    grouping: 5,
    transition: { effect: "none", entranceDurationMs: 600, speed: 1 },
  },
  {
    ...base,
    id: "news-strip",
    name: "CaptionDeck News Strip",
    description: "White text on a dark red lower bar.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.white,
      outlineWidthEm: 0,
      background: {
        mode: "box",
        color: PROPOSED_TEMPLATE_COLORS.darkRed,
        opacity: 0.96,
        paddingEm: 0.42,
        radiusEm: 0,
      },
      maxLineWidth: 0.94,
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.83 },
    grouping: 5,
    transition: { effect: "slide-up", entranceDurationMs: 420, speed: 1 },
  },
  {
    ...base,
    id: "beauty-pastel",
    name: "CaptionDeck Beauty Pastel",
    description: "Dark text on a soft pink rounded box.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.deepBrown,
      outlineWidthEm: 0,
      shadowBlurEm: 0,
      background: {
        mode: "pill",
        color: PROPOSED_TEMPLATE_COLORS.softPink,
        opacity: 0.96,
        paddingEm: 0.44,
        radiusEm: 0.38,
      },
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.75 },
    grouping: 4,
    transition: { effect: "soft-rise", entranceDurationMs: 480, speed: 0.9 },
  },
  {
    ...base,
    id: "highlighter",
    name: "CaptionDeck Highlighter",
    description: "White text with a yellow active-word box and dark type.",
    style: makeStyle({ fontFamily: "noto-sans-sinhala" }),
    highlight: makeHighlight({
      enabled: true,
      activeWordTextColor: PROPOSED_TEMPLATE_COLORS.deepBrown,
      activeWordBox: {
        enabled: true,
        fillColor: PROPOSED_TEMPLATE_COLORS.yellow,
        textColor: PROPOSED_TEMPLATE_COLORS.deepBrown,
        opacity: 0.96,
        paddingEm: 0.22,
        radiusEm: 0.12,
      },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.74 },
    grouping: 3,
    transition: { effect: "fade", entranceDurationMs: 360, speed: 1 },
  },
  {
    ...base,
    id: "karaoke-pop",
    name: "CaptionDeck Karaoke Pop",
    description: "White text with a pink active word and a pop entrance.",
    style: makeStyle({ fontFamily: "noto-sans-sinhala" }),
    highlight: makeHighlight({
      enabled: true,
      activeWordTextColor: PROPOSED_TEMPLATE_COLORS.pink,
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.72 },
    grouping: 3,
    transition: { effect: "pop", entranceDurationMs: 360, speed: 1.15 },
  },
  {
    ...base,
    id: "minimal-lower-third",
    name: "CaptionDeck Minimal Lower Third",
    description: "Small white text on a thin dark lower bar.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fontSize: 0.044,
      fontWeight: 400,
      fillColor: PROPOSED_TEMPLATE_COLORS.white,
      outlineWidthEm: 0,
      shadowBlurEm: 0,
      background: {
        mode: "box",
        color: PROPOSED_TEMPLATE_COLORS.nearBlack,
        opacity: 0.84,
        paddingEm: 0.24,
        radiusEm: 0.04,
      },
      maxLineWidth: 0.82,
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.86 },
    grouping: 5,
    transition: { effect: "soft-rise", entranceDurationMs: 420, speed: 1 },
  },
  {
    ...base,
    id: "big-centered-emphasis",
    name: "CaptionDeck Big Centered Emphasis",
    description: "Large centered copy with short two-word grouping.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fontSize: 0.075,
      fontWeight: 700,
      maxLineWidth: 0.78,
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.5 },
    grouping: 2,
    transition: { effect: "pop", entranceDurationMs: 400, speed: 1 },
  },
  {
    ...base,
    id: "mono-dark-box",
    name: "CaptionDeck Mono Dark Box",
    description: "Light text on a near-black rectangular box.",
    style: makeStyle({
      fontFamily: "inter",
      fontWeight: 400,
      fillColor: PROPOSED_TEMPLATE_COLORS.warmWhite,
      outlineWidthEm: 0,
      shadowBlurEm: 0,
      background: {
        mode: "box",
        color: PROPOSED_TEMPLATE_COLORS.nearBlack,
        opacity: 0.94,
        paddingEm: 0.4,
        radiusEm: 0.08,
      },
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.76 },
    grouping: 4,
    transition: { effect: "none", entranceDurationMs: 600, speed: 1 },
  },
  {
    ...base,
    id: "sunrise-gold",
    name: "CaptionDeck Sunrise Gold",
    description: "Gold text with a dark outline and a soft-rise entrance.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.gold,
      outlineColor: PROPOSED_TEMPLATE_COLORS.deepBrown,
      outlineWidthEm: 0.19,
    }),
    highlight: makeHighlight({ enabled: false }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.7 },
    grouping: 4,
    transition: { effect: "soft-rise", entranceDurationMs: 500, speed: 0.9 },
  },
  {
    ...base,
    id: "spoken-teal",
    name: "CaptionDeck Spoken Teal",
    description: "White copy with a teal active word.",
    style: makeStyle({ fontFamily: "noto-sans-sinhala" }),
    highlight: makeHighlight({
      enabled: true,
      activeWordTextColor: PROPOSED_TEMPLATE_COLORS.teal,
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.76 },
    grouping: 3,
    transition: { effect: "fade", entranceDurationMs: 380, speed: 1 },
  },
];

const VARIANT_PALETTES = [
  ["Copper", "#F8F2EA", "#DCAF86", "#BA8152", "#DCAF86", "#BA8152", "#241A14", "#241A14"],
  ["Teal", "#FFFFFF", "#B8FFF4", "#20C7B0", "#20C7B0", "#20C7B0", "#102B2A", "#102B2A"],
  ["Rose", "#FFFFFF", "#FFD1E2", "#FF5D9E", "#FF5D9E", "#FF5D9E", "#321823", "#321823"],
  ["Gold", "#FFF6CE", "#F5C542", "#F5C542", "#FFD84D", "#F5C542", "#241B08", "#241B08"],
  ["Cyan", "#FFFFFF", "#A5F3FC", "#22D3EE", "#22D3EE", "#22D3EE", "#10242A", "#10242A"],
  ["Mono", "#FFFFFF", "#C9C9C9", "#E5E5E5", "#FFFFFF", "#FFFFFF", "#000000", "#151515"],
] as const;

function originalColorRoles(
  template: Omit<BuiltinCaptionTemplate, "colorRoles" | "colorVariants">,
): TemplateColorRoles {
  return {
    text: template.style.fillColor,
    textSecond: template.style.textFill.stops.at(-1) ?? template.style.fillColor,
    accent: template.style.firstWordAccentColor ?? template.style.fillColor,
    highlight: template.highlight.activeWordTextColor,
    glow: template.style.glow.color,
    outline: template.style.outlineColor,
    box: template.style.background.color,
  };
}

function variantsFor(templateId: string): readonly TemplateColorVariant[] {
  return VARIANT_PALETTES.map(([
    name, text, textSecond, accent, highlight, glow, outline, box,
  ], index) => ({
    id: `${templateId}-${index + 1}`,
    name,
    roles: { text, textSecond, accent, highlight, glow, outline, box },
  }));
}

export const BUILTIN_CAPTION_TEMPLATES: readonly BuiltinCaptionTemplate[] = deepFreeze(
  TEMPLATE_CONFIGURATIONS.map((template) => ({
    ...template,
    colorRoles: originalColorRoles(template),
    colorVariants: variantsFor(template.id),
  })),
);

export function recolorConfiguration(
  configuration: Pick<ProjectStyleConfiguration, "style" | "highlight">,
  roles: TemplateColorRoles,
): Pick<ProjectStyleConfiguration, "style" | "highlight"> {
  return {
    style: {
      ...configuration.style,
      fillColor: roles.text,
      fc: roles.text,
      textFill: {
        ...configuration.style.textFill,
        stops: configuration.style.textFill.stops.length === 3
          ? [roles.text, roles.textSecond, roles.text]
          : [roles.text, roles.textSecond],
      },
      firstWordAccentColor: roles.accent,
      outlineColor: roles.outline,
      sc: roles.outline,
      glow: { ...configuration.style.glow, color: roles.glow },
      background: { ...configuration.style.background, color: roles.box },
    },
    highlight: {
      ...configuration.highlight,
      activeWordTextColor: roles.highlight,
      activeWordBox: {
        ...configuration.highlight.activeWordBox,
        fillColor: roles.highlight,
      },
    },
  };
}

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
