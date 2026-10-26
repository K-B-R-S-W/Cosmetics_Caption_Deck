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
  | "spoken-teal"
  | "radiant-gold"
  | "silver-edge"
  | "ember-word-block"
  | "cyan-halo-box"
  | "lime-pulse"
  | "clean-bold"
  | "soft-editorial"
  | "mint-aura"
  | "crimson-gold-pop"
  | "midnight-neon"
  | "cream-classic"
  | "sunlit-marker"
  | "voice-sweep"
  | "voice-sweep-box";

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
  overrides: Omit<Partial<CaptionGlobalStyle>, "background" | "textFill" | "glow"> & {
    background?: Partial<CaptionGlobalStyle["background"]>;
    textFill?: Partial<CaptionGlobalStyle["textFill"]>;
    glow?: Partial<CaptionGlobalStyle["glow"]>;
  } = {},
): CaptionGlobalStyle {
  const background = {
    ...DEFAULT_GLOBAL_STYLE.background,
    ...overrides.background,
  };
  const textFill = {
    ...DEFAULT_GLOBAL_STYLE.textFill,
    ...overrides.textFill,
  } as CaptionGlobalStyle["textFill"];
  const glow = {
    ...DEFAULT_GLOBAL_STYLE.glow,
    ...overrides.glow,
  };
  const style = {
    ...DEFAULT_GLOBAL_STYLE,
    ...overrides,
    background,
    textFill,
    glow,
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

const ORIGINAL_TEMPLATE_CONFIGURATIONS: readonly Omit<BuiltinCaptionTemplate,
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
    highlight: makeHighlight({ mode: "off" }),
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
      mode: "active-word",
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
      mode: "active-word",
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
    highlight: makeHighlight({ mode: "off" }),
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
      mode: "active-word",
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
    highlight: makeHighlight({ mode: "off" }),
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
    highlight: makeHighlight({ mode: "off" }),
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
    highlight: makeHighlight({ mode: "off" }),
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
    highlight: makeHighlight({ mode: "off" }),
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
    highlight: makeHighlight({ mode: "off" }),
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
      mode: "active-word",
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
      mode: "active-word",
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
    highlight: makeHighlight({ mode: "off" }),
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
    highlight: makeHighlight({ mode: "off" }),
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
    highlight: makeHighlight({ mode: "off" }),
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
    highlight: makeHighlight({ mode: "off" }),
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
      mode: "active-word",
      activeWordTextColor: PROPOSED_TEMPLATE_COLORS.teal,
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.76 },
    grouping: 3,
    transition: { effect: "fade", entranceDurationMs: 380, speed: 1 },
  },
  {
    ...base,
    id: "radiant-gold",
    name: "CaptionDeck Radiant Gold",
    description: "A metallic gold gradient with a warm halo and word block.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fontWeight: 700,
      fillColor: "#F5C542",
      textFill: { mode: "linear-gradient", stops: ["#FFF4B0", "#F5C542", "#C98618"], angleDeg: 90 },
      firstWordAccentColor: "#FFFFFF",
      outlineColor: "#28191B",
      outlineWidthEm: 0.16,
      glow: { color: "#F5C542", blurEm: 0.34, strength: 0.55 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#28191B",
      activeWordBox: { enabled: true, fillColor: "#F5C542", textColor: "#28191B", opacity: 0.95, paddingEm: 0.22, radiusEm: 0.12 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.72 },
    grouping: 3,
    transition: { effect: "soft-rise", entranceDurationMs: 440, speed: 1 },
  },
  {
    ...base,
    id: "silver-edge",
    name: "CaptionDeck Silver Edge",
    description: "Cool silver gradient text with a crisp cyan first-word accent.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: "#E5E7EB",
      textFill: { mode: "linear-gradient", stops: ["#FFFFFF", "#AEB7C4", "#F8FAFC"], angleDeg: 90 },
      firstWordAccentColor: "#67E8F9",
      outlineColor: "#111827",
      outlineWidthEm: 0.18,
      glow: { color: "#A5F3FC", blurEm: 0.16, strength: 0.28 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#0E2933",
      activeWordBox: { enabled: true, fillColor: "#67E8F9", textColor: "#0E2933", opacity: 0.92, paddingEm: 0.18, radiusEm: 0.08 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.76 },
    grouping: 4,
    transition: { effect: "fade", entranceDurationMs: 360, speed: 1 },
  },
  {
    ...base,
    id: "ember-word-block",
    name: "CaptionDeck Ember Block",
    description: "Orange-to-red lettering with a dark active-word block.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: "#FF8A3D",
      textFill: { mode: "linear-gradient", stops: ["#FFD166", "#FF8A3D", "#FF4F45"], angleDeg: 0 },
      firstWordAccentColor: "#FFFFFF",
      outlineColor: "#30120D",
      outlineWidthEm: 0.2,
      glow: { color: "#FF4F45", blurEm: 0.2, strength: 0.35 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#FFD166",
      activeWordBox: { enabled: true, fillColor: "#30120D", textColor: "#FFD166", opacity: 0.94, paddingEm: 0.24, radiusEm: 0.08 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.74 },
    grouping: 2,
    transition: { effect: "pop", entranceDurationMs: 360, speed: 1.12 },
  },
  {
    ...base,
    id: "cyan-halo-box",
    name: "CaptionDeck Cyan Halo",
    description: "Cyan gradient copy, luminous edge and a midnight rounded box.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: "#A5F3FC",
      textFill: { mode: "linear-gradient", stops: ["#FFFFFF", "#22D3EE"], angleDeg: 15 },
      firstWordAccentColor: "#F0FDFA",
      outlineColor: "#083344",
      outlineWidthEm: 0.12,
      glow: { color: "#22D3EE", blurEm: 0.38, strength: 0.6 },
      background: { mode: "pill", color: "#10242A", opacity: 0.88, paddingEm: 0.42, radiusEm: 0.32 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#10242A",
      activeWordBox: { enabled: true, fillColor: "#22D3EE", textColor: "#10242A", opacity: 0.96, paddingEm: 0.2, radiusEm: 0.18 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.76 },
    grouping: 3,
    transition: { effect: "slide-up", entranceDurationMs: 460, speed: 1 },
  },
  {
    ...base,
    id: "lime-pulse",
    name: "CaptionDeck Lime Pulse",
    description: "Fresh lime gradient with a black pulse block for the spoken word.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fontWeight: 700,
      fillColor: "#A3FF5F",
      textFill: { mode: "linear-gradient", stops: ["#F4FFD9", "#A3FF5F"], angleDeg: 90 },
      firstWordAccentColor: "#FFFFFF",
      outlineColor: "#10210A",
      outlineWidthEm: 0.2,
      glow: { color: "#A3FF5F", blurEm: 0.24, strength: 0.4 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#A3FF5F",
      activeWordBox: { enabled: true, fillColor: "#10210A", textColor: "#A3FF5F", opacity: 0.95, paddingEm: 0.22, radiusEm: 0.1 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.7 },
    grouping: 3,
    transition: { effect: "pop", entranceDurationMs: 340, speed: 1.15 },
  },
  {
    ...base,
    id: "clean-bold",
    name: "CaptionDeck Clean Bold",
    description: "High-contrast white type with a restrained gold accent.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fontSize: 0.064,
      fontWeight: 700,
      fillColor: "#FFFFFF",
      textFill: { mode: "linear-gradient", stops: ["#FFFFFF", "#E5E7EB"], angleDeg: 90 },
      firstWordAccentColor: "#F5C542",
      outlineColor: "#000000",
      outlineWidthEm: 0.23,
      glow: { color: "#FFFFFF", blurEm: 0.08, strength: 0.18 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#151515",
      activeWordBox: { enabled: true, fillColor: "#F5C542", textColor: "#151515", opacity: 0.94, paddingEm: 0.18, radiusEm: 0.08 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.72 },
    grouping: 3,
    transition: { effect: "none", entranceDurationMs: 400, speed: 1 },
  },
  {
    ...base,
    id: "soft-editorial",
    name: "CaptionDeck Soft Editorial",
    description: "A gentle blush gradient with a warm editorial glow.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fontWeight: 400,
      fillColor: "#FFF7ED",
      textFill: { mode: "linear-gradient", stops: ["#FFF7ED", "#F4C7D4"], angleDeg: 25 },
      firstWordAccentColor: "#FF8A8A",
      outlineColor: "#3B2228",
      outlineWidthEm: 0.16,
      shadowPreset: "soft",
      shadowColor: "rgba(0,0,0,0.38)",
      shadowBlurEm: 0.12,
      shadowOffsetYEm: 0.04,
      glow: { color: "#F4C7D4", blurEm: 0.2, strength: 0.28 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#3B2228",
      activeWordBox: { enabled: true, fillColor: "#F4C7D4", textColor: "#3B2228", opacity: 0.9, paddingEm: 0.18, radiusEm: 0.2 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.75 },
    grouping: 4,
    transition: { effect: "soft-rise", entranceDurationMs: 520, speed: 0.85 },
  },
  {
    ...base,
    id: "mint-aura",
    name: "CaptionDeck Mint Aura",
    description: "Mint-to-white gradient type with a soft teal aura.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: "#B8FFF4",
      textFill: { mode: "linear-gradient", stops: ["#FFFFFF", "#B8FFF4", "#5EEAD4"], angleDeg: 90 },
      firstWordAccentColor: "#20C7B0",
      outlineColor: "#102B2A",
      outlineWidthEm: 0.15,
      glow: { color: "#20C7B0", blurEm: 0.34, strength: 0.5 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#102B2A",
      activeWordBox: { enabled: true, fillColor: "#5EEAD4", textColor: "#102B2A", opacity: 0.95, paddingEm: 0.2, radiusEm: 0.18 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.74 },
    grouping: "auto",
    transition: { effect: "fade", entranceDurationMs: 420, speed: 1 },
  },
  {
    ...base,
    id: "crimson-gold-pop",
    name: "CaptionDeck Crimson Spark",
    description: "Crimson and gold gradient copy with a punchy gold word block.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fontWeight: 700,
      fillColor: "#FF4F45",
      textFill: { mode: "linear-gradient", stops: ["#FF4F45", "#F5C542"], angleDeg: 0 },
      firstWordAccentColor: "#FFFFFF",
      outlineColor: "#2D0A0C",
      outlineWidthEm: 0.2,
      glow: { color: "#FF4F45", blurEm: 0.3, strength: 0.46 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#2D0A0C",
      activeWordBox: { enabled: true, fillColor: "#F5C542", textColor: "#2D0A0C", opacity: 0.96, paddingEm: 0.24, radiusEm: 0.08 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.71 },
    grouping: 2,
    transition: { effect: "pop", entranceDurationMs: 340, speed: 1.18 },
  },
  {
    ...base,
    id: "midnight-neon",
    name: "CaptionDeck Midnight Neon",
    description: "Cyan-to-pink neon lettering on a translucent midnight panel.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: "#22D3EE",
      textFill: { mode: "linear-gradient", stops: ["#22D3EE", "#FF5D9E"], angleDeg: 0 },
      firstWordAccentColor: "#FFFFFF",
      outlineColor: "#070B1A",
      outlineWidthEm: 0.14,
      shadowPreset: "wide-blur",
      shadowColor: "rgba(0,0,0,0.64)",
      shadowBlurEm: 0.38,
      shadowOffsetYEm: 0.06,
      glow: { color: "#22D3EE", blurEm: 0.46, strength: 0.72 },
      background: { mode: "box", color: "#070B1A", opacity: 0.86, paddingEm: 0.4, radiusEm: 0.12 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#070B1A",
      activeWordBox: { enabled: true, fillColor: "#FF5D9E", textColor: "#070B1A", opacity: 0.96, paddingEm: 0.2, radiusEm: 0.14 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.76 },
    grouping: 3,
    transition: { effect: "slide-up", entranceDurationMs: 440, speed: 1.05 },
  },
  {
    ...base,
    id: "cream-classic",
    name: "CaptionDeck Cream Classic",
    description: "Warm cream gradient copy with a refined cocoa outline.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fontWeight: 400,
      fillColor: "#FFF2D2",
      textFill: { mode: "linear-gradient", stops: ["#FFF8E7", "#EBCB91"], angleDeg: 90 },
      firstWordAccentColor: "#F5C542",
      outlineColor: "#3A2718",
      outlineWidthEm: 0.13,
      glow: { color: "#FFF2D2", blurEm: 0.14, strength: 0.2 },
      background: { mode: "pill", color: "#28191B", opacity: 0.78, paddingEm: 0.38, radiusEm: 0.3 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#28191B",
      activeWordBox: { enabled: true, fillColor: "#F5C542", textColor: "#28191B", opacity: 0.92, paddingEm: 0.18, radiusEm: 0.16 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.78 },
    grouping: 5,
    transition: { effect: "fade", entranceDurationMs: 480, speed: 0.9 },
  },
  {
    ...base,
    id: "sunlit-marker",
    name: "CaptionDeck Sunlit Marker",
    description: "Bright white gradient text with a yellow marker block.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: "#FFFFFF",
      textFill: { mode: "linear-gradient", stops: ["#FFFFFF", "#FFF4A3"], angleDeg: 90 },
      firstWordAccentColor: "#FFD84D",
      outlineColor: "#151515",
      outlineWidthEm: 0.18,
      glow: { color: "#FFD84D", blurEm: 0.18, strength: 0.3 },
    }),
    highlight: makeHighlight({
      mode: "active-word",
      activeWordTextColor: "#151515",
      activeWordBox: { enabled: true, fillColor: "#FFD84D", textColor: "#151515", opacity: 0.96, paddingEm: 0.2, radiusEm: 0.06 },
    }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.73 },
    grouping: 3,
    transition: { effect: "soft-rise", entranceDurationMs: 380, speed: 1 },
  },
];

// Stage 4c additions are separate so the original 30 configurations stay byte-identical.
const SWEEP_TEMPLATE_CONFIGURATIONS: typeof ORIGINAL_TEMPLATE_CONFIGURATIONS = [
  {
    ...base,
    id: "voice-sweep",
    name: "CaptionDeck Voice Sweep",
    description: "White words fill with warm gold as the voice moves through the caption.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.white,
      outlineColor: PROPOSED_TEMPLATE_COLORS.black,
      outlineWidthEm: 0.18,
      shadowBlurEm: 0,
      background: { mode: "none" },
    }),
    highlight: makeHighlight({ mode: "sweep", sweptColor: PROPOSED_TEMPLATE_COLORS.gold,
      baseColor: null, keepFilled: true, direction: "ltr", featherEm: 0.05 }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.76 },
    grouping: 3,
    transition: { effect: "fade", entranceDurationMs: 420, speed: 1 },
  },
  {
    ...base,
    id: "voice-sweep-box",
    name: "CaptionDeck Voice Sweep Box",
    description: "An orange voice-following fill on a dark rounded pill for busy footage.",
    style: makeStyle({
      fontFamily: "noto-sans-sinhala",
      fillColor: PROPOSED_TEMPLATE_COLORS.white,
      outlineColor: PROPOSED_TEMPLATE_COLORS.black,
      outlineWidthEm: 0.14,
      shadowBlurEm: 0,
      background: { mode: "pill", color: PROPOSED_TEMPLATE_COLORS.black,
        opacity: 0.9, paddingEm: 0.4, radiusEm: 0.32 },
    }),
    highlight: makeHighlight({ mode: "sweep", sweptColor: PROPOSED_TEMPLATE_COLORS.orange,
      baseColor: null, keepFilled: true, direction: "ltr", featherEm: 0.1 }),
    position: { ...DEFAULT_CAPTION_POSITION, y: 0.78 },
    grouping: 4,
    transition: { effect: "soft-rise", entranceDurationMs: 480, speed: 1 },
  },
];

const TEMPLATE_CONFIGURATIONS = [...ORIGINAL_TEMPLATE_CONFIGURATIONS, ...SWEEP_TEMPLATE_CONFIGURATIONS];

/** Proposed sweep colors: >=1.5:1 against white base text and >=4.5:1
 * against the black outline and worst-case white footage under the 90% black pill.
 * Never reuse the ordinary palettes, whose Mono variant has white-on-white highlight.
 */
const SWEEP_VARIANT_COLORS = [
  ["Amber", PROPOSED_TEMPLATE_COLORS.orange],
  ["Rose", PROPOSED_TEMPLATE_COLORS.pink],
  ["Mint", PROPOSED_TEMPLATE_COLORS.teal],
  ["Sky", PROPOSED_TEMPLATE_COLORS.cyan],
  ["Coral", PROPOSED_TEMPLATE_COLORS.red],
  ["Blush", PROPOSED_TEMPLATE_COLORS.softPink],
] as const;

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
    highlight: template.highlight.mode === "sweep"
      ? template.highlight.sweptColor : template.highlight.activeWordTextColor,
    glow: template.style.glow.color,
    outline: template.style.outlineColor,
    box: template.style.background.color,
  };
}

function variantsFor(templateId: string): readonly TemplateColorVariant[] {
  if (templateId === "voice-sweep" || templateId === "voice-sweep-box") {
    return SWEEP_VARIANT_COLORS.map(([name, highlight], index) => ({
      id: `${templateId}-${index + 1}`, name,
      roles: { text: PROPOSED_TEMPLATE_COLORS.white, textSecond: PROPOSED_TEMPLATE_COLORS.white,
        accent: PROPOSED_TEMPLATE_COLORS.white, highlight, glow: PROPOSED_TEMPLATE_COLORS.black,
        outline: PROPOSED_TEMPLATE_COLORS.black, box: PROPOSED_TEMPLATE_COLORS.black },
    }));
  }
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
      ...(configuration.highlight.mode === "sweep" ? { sweptColor: roles.highlight } : {}),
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
